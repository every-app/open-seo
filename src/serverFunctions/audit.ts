import { AppError } from "@/server/lib/errors";
import {
  getSchedule,
  saveSchedule,
} from "@/server/features/audit/services/auditSchedule";
import { isAuditRenderingAllowed } from "@/server/lib/audit/rendering-policy";
import { CrawlerCredentialService } from "@/server/features/audit/services/CrawlerCredentialService";
import { createServerFn } from "@tanstack/react-start";
import { waitUntil } from "cloudflare:workers";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { AuditService } from "@/server/features/audit/services/AuditService";
import { AuditResultsService } from "@/server/features/audit/services/AuditResultsService";
import { captureServerEvent } from "@/server/lib/posthog";
import {
  requireProjectContext,
  requireProjectRead,
} from "@/serverFunctions/middleware";
import {
  deleteAuditSchema,
  getAuditHistorySchema,
  getAuditIssuesSchema,
  getAuditPagesSchema,
  getAuditSummarySchema,
  getAuditStatusSchema,
  getCrawlProgressSchema,
  startAuditSchema,
  saveAuditScheduleSchema,
} from "@/types/schemas/audit";

export const startAudit = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(startAuditSchema)
  .handler(async ({ data, context }) => {
    const limitTier = await AuditService.resolveAuditLimitTier(context);
    // The dashboard's scan button always asks for rendering; installs with no
    // renderer (Docker without a Context key) crawl without it instead of
    // failing. The launch form only offers rendering where it's available.
    const renderJavaScript =
      data.renderJavaScript && (await isAuditRenderingAllowed());

    let result;
    try {
      result = await AuditService.startAudit({
        actorUserId: context.userId,
        billingCustomer: context,
        projectId: context.projectId,
        startUrl: data.startUrl,
        scope: data.scope,
        maxPages: data.maxPages,
        lighthouseStrategy: data.lighthouseStrategy,
        limitTier,
        renderJavaScript,
        excludePaths: data.excludePaths,
      });
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === "AUDIT_ALREADY_RUNNING" &&
        error.details?.auditId
      ) {
        return { auditId: error.details.auditId, alreadyRunning: true };
      }
      throw error;
    }
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "site_audit:start",
        organizationId: context.organizationId,
        properties: {
          project_id: context.projectId,
          max_pages: data.maxPages ?? 50,
          run_lighthouse: data.lighthouseStrategy !== "none",
          plan_tier: limitTier,
        },
      }),
    );

    return { ...result, alreadyRunning: false };
  });

export const getAuditStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getAuditStatusSchema)
  .handler(async ({ data, context }) => {
    return AuditService.getStatus(data.auditId, context.projectId);
  });

export const getAuditSummary = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getAuditSummarySchema)
  .handler(async ({ data, context }) => {
    return AuditResultsService.getSummary(data.auditId, context.projectId);
  });

export const getAuditPages = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getAuditPagesSchema)
  .handler(async ({ data, context }) => {
    const { projectId: _projectId, ...input } = data;
    return AuditResultsService.getPages(input, context.projectId);
  });

export const getAuditIssues = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getAuditIssuesSchema)
  .handler(async ({ data, context }) => {
    const { projectId: _projectId, ...input } = data;
    return AuditResultsService.getIssues(input, context.projectId);
  });

export const getAuditHistory = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getAuditHistorySchema)
  .handler(async ({ context }) => {
    return AuditService.getHistory(context.projectId);
  });

export const getCrawlProgress = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getCrawlProgressSchema)
  .handler(async ({ data, context }) => {
    return AuditService.getCrawlProgress(data.auditId, context.projectId);
  });

export const deleteAudit = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(deleteAuditSchema)
  .handler(async ({ data, context }) => {
    // Deleting audits frees the org's free-plan capacity ceiling (a SUM over
    // audit rows), so it gets the same destructive-action gate as archiving.
    requireOrgPermission(context, { project: ["delete"] });
    await AuditService.remove(data.auditId, context.projectId);
    return { success: true };
  });

export const getAuditCapabilities = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getAuditHistorySchema)
  .handler(async () => ({
    canRenderJavaScript: await isAuditRenderingAllowed(),
    // Saving and replaying Shopify crawler access needs the optional
    // CRAWLER_ACCESS_SECRET.
    canStoreCrawlerAccess: await CrawlerCredentialService.hasEncryptionKey(),
  }));

export const getAuditSchedule = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(getAuditHistorySchema)
  .handler(({ context }) => getSchedule(context, context.project.domain));

export const saveAuditSchedule = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(saveAuditScheduleSchema)
  .handler(async ({ context, data }) => {
    await saveSchedule(context, data);
    return { success: true };
  });
