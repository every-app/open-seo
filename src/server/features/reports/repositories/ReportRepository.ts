import {
  and,
  count,
  desc,
  eq,
  isNotNull,
  isNull,
  ne,
  sql,
  sum,
} from "drizzle-orm";
import { db } from "@/db";
import { projects, reportBranding, reports } from "@/db/schema";
import {
  reportBrandingSchema,
  type ReportBranding,
} from "@/types/schemas/reportBranding";
import { AppError } from "@/server/lib/errors";
import { StarterSkill } from "@/types/schemas/agent";
import type {
  ReportHistoryQuery,
  ReportMetadata,
} from "@/types/schemas/reports";
import { reportHistoryClauses } from "./reportHistoryClauses";
import { reportSetupSchema } from "@/types/schemas/reportRuns";

// Backing store for reports. Every query filters on `project_id` as well as
// `id`: callers authorize the projectId they were given, not the child row, so
// a guessed id from another project must not resolve.
//
// `html` is never selected here except by getReportHtml — a list read that
// pulled documents would put megabytes on the app worker's heap.

const metadataColumns = {
  id: reports.id,
  projectId: reports.projectId,
  title: reports.title,
  summary: reports.summary,
  skill: reports.skill,
  templateId: reports.templateId,
  createdBy: reports.createdBy,
  createdByUserId: reports.createdByUserId,
  sizeBytes: reports.sizeBytes,
  skillsOutdated: reports.skillsOutdated,
  shareToken: reports.shareToken,
  sharedAt: reports.sharedAt,
  createdAt: reports.createdAt,
  updatedAt: reports.updatedAt,
};

async function listReports(params: {
  projectId: string;
  limit: number;
  offset: number;
}): Promise<ReportMetadata[]> {
  return (
    db
      .select(metadataColumns)
      .from(reports)
      .where(eq(reports.projectId, params.projectId))
      // Matches reports_project_updated_idx; `id` breaks same-timestamp ties so
      // the order is total.
      .orderBy(desc(reports.updatedAt), desc(reports.id))
      .limit(params.limit)
      .offset(params.offset)
  );
}

async function listReportHistory(
  params: ReportHistoryQuery & { canViewDetails: boolean },
) {
  const project = eq(reports.projectId, params.projectId);
  const { match, sort } = reportHistoryClauses(params);
  const [rows, [counts]] = await Promise.all([
    db
      .select(metadataColumns)
      .from(reports)
      .where(and(project, match))
      .orderBy(sort, desc(reports.id))
      .limit(params.limit)
      .offset(params.offset),
    db
      .select({
        totalCount: count(),
        matchCount: match ? count(sql`case when ${match} then 1 end`) : count(),
        audits: count(
          sql`case when ${reports.skill} = ${StarterSkill.SeoAudit} then 1 end`,
        ),
      })
      .from(reports)
      .where(project),
  ]);
  return {
    reports: rows,
    totalCount: counts.totalCount,
    matchCount: counts.matchCount,
    hasSeoAudit: counts.audits > 0,
  };
}

async function getReport(
  projectId: string,
  reportId: string,
): Promise<ReportMetadata | null> {
  const [row] = await db
    .select(metadataColumns)
    .from(reports)
    .where(and(eq(reports.id, reportId), eq(reports.projectId, projectId)))
    .limit(1);
  return row ?? null;
}

// The one query that is not project-scoped, and the only one allowed to be:
// the render route (/r/<reportId>) arrives with a report id and nothing else.
// It returns the owning project id alone — no content, no metadata — and the
// caller authorizes that project before reading anything else.
async function getReportProjectId(reportId: string): Promise<string | null> {
  const [row] = await db
    .select({ projectId: reports.projectId })
    .from(reports)
    .where(eq(reports.id, reportId))
    .limit(1);
  return row?.projectId ?? null;
}

async function getReportHtml(
  projectId: string,
  reportId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ html: reports.html })
    .from(reports)
    .where(and(eq(reports.id, reportId), eq(reports.projectId, projectId)))
    .limit(1);
  return row?.html ?? null;
}

// Metadata and document in one read, for get_report's includeHtml path — the
// only caller that needs both, and the only reason to select `html` alongside
// the metadata columns.
async function getReportWithHtml(
  projectId: string,
  reportId: string,
): Promise<(ReportMetadata & { html: string }) | null> {
  const [row] = await db
    .select({ ...metadataColumns, html: reports.html })
    .from(reports)
    .where(and(eq(reports.id, reportId), eq(reports.projectId, projectId)))
    .limit(1);
  return row ?? null;
}

async function findReportByTitle(
  projectId: string,
  title: string,
): Promise<{ id: string; title: string } | null> {
  const [row] = await db
    .select({ id: reports.id, title: reports.title })
    .from(reports)
    .where(and(eq(reports.projectId, projectId), eq(reports.title, title)))
    .limit(1);
  return row ?? null;
}

async function countReports(projectId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(reports)
    .where(eq(reports.projectId, projectId));
  return row?.value ?? 0;
}

// Stored bytes across every project the organization owns. SUM() comes back as
// a string on Postgres and a number on SQLite, and as null on an empty set.
async function sumReportBytesForOrganization(
  organizationId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: sum(reports.sizeBytes) })
    .from(reports)
    .innerJoin(projects, eq(projects.id, reports.projectId))
    .where(eq(projects.organizationId, organizationId));
  return Number(row?.value ?? 0);
}

// createdAt/updatedAt are stamped here, not left to the column defaults: the
// two dialects' defaults render different formats and the list order is a
// lexicographic comparison against app-written ISO stamps.
async function insertReport(params: {
  id: string;
  projectId: string;
  title: string;
  summary: string;
  html: string;
  skill: string | null;
  templateId: string | null;
  guidance?: string;
  createdBy: string;
  createdByUserId: string;
  sizeBytes: number;
  skillsOutdated: boolean;
}): Promise<void> {
  const now = new Date().toISOString();
  await db
    .insert(reports)
    .values({ ...params, createdAt: now, updatedAt: now });
}

// Never include private writing guidance in lists, MCP reads or shared links.
async function getSetup(projectId: string, reportId: string) {
  const [row] = await db
    .select({ skill: reports.skill, guidance: reports.guidance })
    .from(reports)
    .where(and(eq(reports.id, reportId), eq(reports.projectId, projectId)));
  if (!row) throw new AppError("NOT_FOUND");
  return row.guidance === null ? null : reportSetupSchema.parse(row);
}

// Content only: `created_by` and `created_by_user_id` are stamped at create and
// never re-stamped, so "created by" keeps meaning what it says after an agent
// replaces the body.
async function updateReportContent(params: {
  reportId: string;
  projectId: string;
  expectedShareToken: string | null;
  title: string;
  summary: string;
  html: string;
  skill: string | null;
  templateId: string | null;
  sizeBytes: number;
  skillsOutdated: boolean;
}): Promise<void> {
  const [updated] = await db
    .update(reports)
    .set({
      title: params.title,
      summary: params.summary,
      html: params.html,
      skill: params.skill,
      templateId: params.templateId,
      guidance: null,
      sizeBytes: params.sizeBytes,
      skillsOutdated: params.skillsOutdated,
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(reports.id, params.reportId),
        eq(reports.projectId, params.projectId),
        params.expectedShareToken === null
          ? isNull(reports.shareToken)
          : eq(reports.shareToken, params.expectedShareToken),
      ),
    )
    .returning({ id: reports.id });
  if (!updated) {
    throw new AppError(
      "CONFLICT",
      "The report or its sharing settings changed during the save. Reload the report and check its public link before replacing it.",
    );
  }
}

// The share link's own read, and the second query here with no project id to
// scope it: `/s/<token>` arrives with a token and nothing else. The token is
// the authorization, so the row is joined to its project for the organization
// id (telemetry grouping) and the archived flag the public page renders.
async function getSharedReportByToken(token: string): Promise<{
  id: string;
  projectId: string;
  organizationId: string;
  projectDomain: string | null;
  title: string;
  summary: string;
  skill: string | null;
  updatedAt: string;
  archived: boolean;
  branding: ReportBranding | null;
  brandingUpdatedAt?: string;
} | null> {
  const [row] = await db
    .select({
      id: reports.id,
      projectId: reports.projectId,
      organizationId: projects.organizationId,
      projectDomain: projects.domain,
      title: reports.title,
      summary: reports.summary,
      skill: reports.skill,
      updatedAt: reports.updatedAt,
      archivedAt: projects.archivedAt,
      branding: reportBranding,
    })
    .from(reports)
    .innerJoin(projects, eq(projects.id, reports.projectId))
    .leftJoin(
      reportBranding,
      eq(projects.organizationId, reportBranding.organizationId),
    )
    .where(eq(reports.shareToken, token))
    .limit(1);
  if (!row) return null;
  const { archivedAt, branding, ...report } = row;
  return {
    ...report,
    archived: archivedAt !== null,
    branding: branding && reportBrandingSchema.parse(branding),
    brandingUpdatedAt: branding?.updatedAt,
  };
}

// Share state only, so minting or revoking a link never touches `updated_at` —
// the app shows "Updated" as when the content last changed, and sharing is not
// a content change.
async function setShareToken(
  projectId: string,
  reportId: string,
  // The service mints both halves, so the token it hands back to the caller
  // and the stamp stored with it come from one clock.
  share: { shareToken: string; sharedAt: string } | null,
): Promise<boolean> {
  const updated = await db
    .update(reports)
    .set({
      shareToken: share?.shareToken ?? null,
      sharedAt: share?.sharedAt ?? null,
    })
    .where(
      and(
        eq(reports.id, reportId),
        eq(reports.projectId, projectId),
        // Concurrent publishers must keep the first token. Revocation clears
        // whichever token is current when the update runs.
        share ? isNull(reports.shareToken) : undefined,
      ),
    )
    .returning({ id: reports.id });
  return updated.length > 0;
}

/** True when a row was deleted; false when the id is not in this project. */
async function deleteReport(
  projectId: string,
  reportId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(reports)
    .where(and(eq(reports.id, reportId), eq(reports.projectId, projectId)))
    .returning({ id: reports.id });
  return deleted.length > 0;
}

/** True when any project in the workspace has a report generated by a skill. */
async function hasSkillReportInOrganization(
  organizationId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: reports.id })
    .from(reports)
    .innerJoin(projects, eq(reports.projectId, projects.id))
    .where(
      and(
        eq(projects.organizationId, organizationId),
        isNotNull(reports.skill),
        ne(reports.skill, ""),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export const ReportRepository = {
  getSetup,
  listReports,
  listReportHistory,
  getReport,
  getReportProjectId,
  getReportHtml,
  getReportWithHtml,
  getSharedReportByToken,
  setShareToken,
  findReportByTitle,
  countReports,
  sumReportBytesForOrganization,
  hasSkillReportInOrganization,
  insertReport,
  updateReportContent,
  deleteReport,
} as const;
