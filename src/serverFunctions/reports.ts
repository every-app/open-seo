import { canWorkInProjects } from "@/lib/org-permissions";
import { createServerFn } from "@tanstack/react-start";
import { omit } from "remeda";
import { z } from "zod";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { ReportService } from "@/server/features/reports/services/ReportService";
import { reportPreview } from "@/server/features/reports/reportPreview";
import { ReportTemplateService } from "@/server/features/reports/services/ReportTemplateService";
import {
  requireProjectContext,
  requireProjectRead,
} from "@/serverFunctions/middleware";
import {
  listReportsSchema,
  type ReportMetadata,
} from "@/types/schemas/reports";

// Reports read path for the app. The `projectId` field in each validator is
// what triggers project authorization (ADR 0001); the service never authorizes.
// The stored `html` is deliberately unreachable from here — the /r/<id> render
// route is its only reader, so no server function can pull documents into the
// app worker's heap.

const reportRefSchema = z.object({
  projectId: z.string().min(1),
  reportId: z.string().min(1),
});

export const getReportSetup = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(reportRefSchema)
  .handler(({ context, data }) =>
    ReportService.getSetup(context.projectId, data.reportId),
  );

export type ReportListItem = Omit<
  ReportMetadata,
  "summary" | "createdByUserId"
> & {
  preview: string;
  /**
   * Display name behind `createdByUserId`, or null when the user is gone
   * (GDPR re-attribution) or has no name. The UI falls back to the client
   * label alone.
   */
  createdByName: string | null;
  /** The template's name, or null when the report followed none or its id no longer resolves in this project. */
  templateName: string | null;
};

// One lookup for all savers and one for all templates, not one per row. The
// project's whole template list is the name lookup: it is capped at ten rows.
async function withDisplayNames(
  reports: ReportMetadata[],
  projectId: string,
  role: string,
): Promise<ReportListItem[]> {
  if (!canWorkInProjects(role)) {
    return reports.map((report) => ({
      ...omit(report, ["summary", "createdByUserId"]),
      preview: "",
      shareToken: null,
      sharedAt: null,
      createdByName: null,
      templateName: null,
    }));
  }
  const userIds = [...new Set(reports.map((report) => report.createdByUserId))];
  const [users, { templates }] = await Promise.all([
    AuthRepository.getHostedUserNames(userIds),
    ReportTemplateService.listReportTemplates(projectId),
  ]);
  const names = new Map(users.map((user) => [user.id, user.name]));
  const templateNames = new Map(templates.map((t) => [t.id, t.name]));
  return reports.map((report) => ({
    ...omit(report, ["summary", "createdByUserId"]),
    preview: reportPreview(report.summary),
    createdByName: names.get(report.createdByUserId) ?? null,
    templateName: report.templateId
      ? (templateNames.get(report.templateId) ?? null)
      : null,
  }));
}

export const listReports = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(listReportsSchema)
  .handler(async ({ data, context }) => {
    const { reports, totalCount, matchCount, hasSeoAudit } =
      await ReportService.listReportHistory({
        ...data,
        projectId: context.projectId,
        canViewDetails: canWorkInProjects(context.role),
      });
    return {
      reports: await withDisplayNames(reports, context.projectId, context.role),
      totalCount,
      matchCount,
      hasSeoAudit,
    };
  });

/** Metadata only. The document itself is served by /r/<reportId>. */
export const getReport = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(reportRefSchema)
  .handler(async ({ data, context }) => {
    const report = await ReportService.getReport(
      context.projectId,
      data.reportId,
    );
    const [withNames] = await withDisplayNames(
      [report],
      context.projectId,
      context.role,
    );
    return withNames;
  });

/**
 * Mints (or returns) the report's public link. The token alone comes back —
 * the app builds `<origin>/s/<token>` client-side, so the same server works on
 * app.openseo.so and a self-hosted hostname without knowing either.
 */
export const shareReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(reportRefSchema)
  .handler(async ({ data, context }) => {
    const report = await ReportService.shareReport({
      projectId: context.projectId,
      reportId: data.reportId,
      userId: context.userId,
      organizationId: context.organizationId,
    });
    return { shareToken: report.shareToken, sharedAt: report.sharedAt };
  });

export const unshareReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(reportRefSchema)
  .handler(async ({ data, context }) => {
    const report = await ReportService.unshareReport({
      projectId: context.projectId,
      reportId: data.reportId,
      userId: context.userId,
      organizationId: context.organizationId,
    });
    return { shareToken: report.shareToken, sharedAt: report.sharedAt };
  });

export const deleteReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(reportRefSchema)
  .handler(async ({ data, context }) => {
    await ReportService.deleteReport(context.projectId, data.reportId);
    return { reportId: data.reportId };
  });
