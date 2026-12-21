import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { waitUntil } from "cloudflare:workers";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { AnalyticsDashboardService } from "@/server/features/analytics/services/AnalyticsDashboardService";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
  ANALYTICS_RECONNECT_CODES,
} from "@/server/lib/analyticsErrors";
import { AppError } from "@/server/lib/errors";
import { captureServerEvent } from "@/server/lib/posthog";
import { AnalyticsProvider } from "@/shared/analytics";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { ga4DashboardInput } from "@/types/schemas/dashboard";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });

const RATE_LIMIT_CODES: ReadonlySet<AnalyticsErrorCode> = new Set([
  AnalyticsErrorCode.Ga4QuotaExhausted,
  AnalyticsErrorCode.RateLimited,
]);

async function dashboardResult<T extends object>(
  read: () => Promise<T | null>,
) {
  try {
    const report = await read();
    return report
      ? { connected: true as const, ...report }
      : { connected: false as const };
  } catch (error) {
    // Not connected, a dead grant or key, or a lost property or project:
    // the card falls back to the connect card instead of retrying a report
    // that can never succeed. Other report errors are real faults.
    if (
      error instanceof AnalyticsReportError &&
      ANALYTICS_RECONNECT_CODES.has(error.code)
    ) {
      return { connected: false as const };
    }
    // The provider's reporting quota is spent: external and transient, not
    // an app fault. RATE_LIMITED keeps it out of error tracking; the card
    // keeps its own "try again" copy.
    if (
      error instanceof AnalyticsReportError &&
      RATE_LIMIT_CODES.has(error.code)
    ) {
      throw new AppError("RATE_LIMITED");
    }
    throw error;
  }
}

/** The dashboard's analytics card, from whichever provider the project uses. */
export const getAnalyticsDashboardReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(({ context }) =>
    dashboardResult(() =>
      AnalyticsDashboardService.getDashboardReport(context.projectId),
    ),
  );

export const getGa4DashboardDetails = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(ga4DashboardInput)
  .handler(({ context, data }) =>
    dashboardResult(() =>
      AnalyticsDashboardService.getGa4Details({
        ...data,
        projectId: context.projectId,
      }),
    ),
  );

/** Each connected provider and which one the dashboard and agents read. */
export const getProjectAnalyticsSources = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const { active, connected } =
      await AnalyticsConnectionService.listProjectAnalytics(context.projectId);
    return {
      canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
      active: active?.provider ?? null,
      connected: connected.map((analytics) => ({
        provider: analytics.provider,
        name: analytics.siteName,
      })),
    };
  });

export const setActiveAnalyticsProvider = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScopedSchema.extend({ provider: z.enum(AnalyticsProvider) }),
  )
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    const { connected } = await AnalyticsConnectionService.listProjectAnalytics(
      context.projectId,
    );
    if (!connected.some((analytics) => analytics.provider === data.provider)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Connect this analytics provider before making it active.",
      );
    }
    await AnalyticsConnectionService.setActiveProvider(
      context.projectId,
      data.provider,
    );
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "analytics:active_provider_set",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId, provider: data.provider },
      }),
    );
    return { active: data.provider };
  });
