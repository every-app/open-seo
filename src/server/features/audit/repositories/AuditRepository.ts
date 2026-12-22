/**
 * Data access layer for site audit tables.
 * Provider-aware (D1 or Postgres) via the `@/db` handle. Covers audits,
 * audit_pages, audit_issues, and stored Lighthouse results. Link edges live
 * in the per-audit scratchpad Durable Object, not here.
 */
import { AppError } from "@/server/lib/errors";
import { AuditStatus } from "@/shared/audit-status";
import { AuditTrigger } from "@/shared/audit-schedule";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  audits,
  auditLighthouseResults,
  auditPages,
  projects,
} from "@/db/schema";
import { AuditScheduleQueries } from "./auditScheduleQueries";
import { insertIssues } from "./auditIssueWrites";
import { insertCrawledBatch, insertLighthouseResults } from "./auditPageWrites";
import type { AuditConfig } from "@/server/lib/audit/types";
import type { PageFetchClass } from "@/shared/audit-fetch-class";

async function createAudit(data: {
  id: string;
  projectId: string;
  trigger: AuditTrigger;
  scheduledFor: string | null;
  startedByUserId: string;
  startUrl: string;
  workflowInstanceId: string;
  config: AuditConfig;
  pagesTotal: number;
  lighthouseTotal: number;
}) {
  const insert = db.insert(audits).values({
    ...data,
    config: JSON.stringify(data.config),
  });
  if (data.trigger === AuditTrigger.Manual) {
    await insert;
    return;
  }
  const [created] = await insert
    .onConflictDoNothing()
    .returning({ id: audits.id });
  if (created) return;
  const [existing] = await db
    .select({ id: audits.id })
    .from(audits)
    .where(
      and(
        eq(audits.projectId, data.projectId),
        sql`${audits.scheduledFor} = ${data.scheduledFor}`,
      ),
    );
  if (existing) return existing;
  throw new AppError("AUDIT_ALREADY_RUNNING");
}

/** Records where the crawl really starts, once the workflow has probed the site. */
async function updateAuditStart(
  auditId: string,
  startUrl: string,
  config: AuditConfig,
) {
  await db
    .update(audits)
    .set({ startUrl, config: JSON.stringify(config) })
    .where(eq(audits.id, auditId));
}

async function updateAuditProgress(
  auditId: string,
  workflowInstanceId: string,
  data: {
    pagesCrawled?: number;
    pagesTotal?: number;
    lighthouseTotal?: number;
    lighthouseCompleted?: number;
    lighthouseFailed?: number;
    currentPhase?: string;
  },
) {
  await db
    .update(audits)
    .set(data)
    .where(
      and(
        eq(audits.id, auditId),
        eq(audits.workflowInstanceId, workflowInstanceId),
      ),
    );
}

async function completeAudit(
  auditId: string,
  workflowInstanceId: string,
  data: {
    status: AuditStatus.Completed | AuditStatus.Refused;
    pagesCrawled: number;
    pagesTotal: number;
  },
) {
  // Like failAudit, only a running audit can finish: a reconciler that already
  // failed it keeps its error instead of showing "completed" beside it.
  await db
    .update(audits)
    .set({
      completedAt: new Date().toISOString(),
      currentPhase: data.status,
      ...data,
    })
    .where(
      and(
        eq(audits.id, auditId),
        eq(audits.workflowInstanceId, workflowInstanceId),
        eq(audits.status, AuditStatus.Running),
      ),
    );
}

async function failAudit(
  auditId: string,
  workflowInstanceId: string,
  errorInfo?: {
    errorCode: string;
    errorDetail: string;
    failedPhase: string | null;
  },
) {
  // Only a running audit can transition to failed: the getStatus reconciler
  // races the workflow's own finalize, and without this guard it could flip
  // a just-completed audit to failed.
  await db
    .update(audits)
    .set({
      status: AuditStatus.Failed,
      completedAt: new Date().toISOString(),
      currentPhase: "failed",
      ...(errorInfo && {
        errorCode: errorInfo.errorCode,
        errorDetail: errorInfo.errorDetail,
        failedPhase: errorInfo.failedPhase,
      }),
    })
    .where(
      and(
        eq(audits.id, auditId),
        eq(audits.workflowInstanceId, workflowInstanceId),
        eq(audits.status, AuditStatus.Running),
      ),
    );
}

async function getAuditForWorkflow(
  auditId: string,
  workflowInstanceId: string,
) {
  return db.query.audits.findFirst({
    where: and(
      eq(audits.id, auditId),
      eq(audits.workflowInstanceId, workflowInstanceId),
    ),
  });
}

async function getAuditForProject(auditId: string, projectId: string) {
  return db.query.audits.findFirst({
    where: and(eq(audits.id, auditId), eq(audits.projectId, projectId)),
  });
}

async function getLatestAuditForProject(projectId: string) {
  return db.query.audits.findFirst({
    where: eq(audits.projectId, projectId),
    orderBy: desc(audits.startedAt),
  });
}

async function getPagesForAudit(auditId: string) {
  return db
    .select({
      id: auditPages.id,
      url: auditPages.url,
      statusCode: auditPages.statusCode,
      fetchClass: auditPages.fetchClass,
      redirectUrl: auditPages.redirectUrl,
      title: auditPages.title,
      metaDescription: auditPages.metaDescription,
      wordCount: auditPages.wordCount,
      isIndexable: auditPages.isIndexable,
      crawlDepth: auditPages.crawlDepth,
      inSitemap: auditPages.inSitemap,
      internalLinkCount: auditPages.internalLinkCount,
      responseTimeMs: auditPages.responseTimeMs,
    })
    .from(auditPages)
    .where(eq(auditPages.auditId, auditId));
}

/** How many of an audit's pages ended in each fetch outcome. */
async function countPagesByFetchClass(
  auditId: string,
): Promise<Record<PageFetchClass, number>> {
  const rows = await db
    .select({ fetchClass: auditPages.fetchClass, pages: count() })
    .from(auditPages)
    .where(eq(auditPages.auditId, auditId))
    .groupBy(auditPages.fetchClass);
  const counts = { ok: 0, blocked: 0, rate_limited: 0, error: 0 };
  for (const row of rows) counts[row.fetchClass] = row.pages;
  return counts;
}

async function hasPagesForAudit(auditId: string): Promise<boolean> {
  const rows = await db
    .select({ id: auditPages.id })
    .from(auditPages)
    .where(eq(auditPages.auditId, auditId))
    .limit(1);
  return rows.length > 0;
}

async function getAuditsByProject(projectId: string) {
  const rows = await db
    .select({ audit: audits })
    .from(audits)
    .where(eq(audits.projectId, projectId))
    .orderBy(desc(audits.startedAt));

  return rows.map(({ audit }) => audit);
}

// Org-scoped: the free-plan quota belongs to the org (the Autumn customer),
// so usage must aggregate across every member — counting per starting user
// would multiply the free ceiling by the member count.
async function getAuditUsageForOrganization(
  organizationId: string,
  projectId: string,
) {
  const running = eq(audits.status, AuditStatus.Running);
  const scheduled = and(running, eq(audits.trigger, AuditTrigger.Scheduled));
  const project = eq(audits.projectId, projectId);
  const units = sql`${audits.pagesTotal} + ${audits.lighthouseTotal}`;
  const [usage] = await db
    .select({
      capacityUnits: sql`coalesce(sum(${units}),0)`.mapWith(Number),
      retainedUnits:
        sql`coalesce(sum(case when ${running} then 0 else ${units} end),0)`.mapWith(
          Number,
        ),
      runningCount: sql`count(case when ${running} then 1 end)`.mapWith(Number),
      scheduledCount: sql`count(case when ${scheduled} then 1 end)`.mapWith(
        Number,
      ),
      projectRunningCount:
        sql`count(case when ${and(project, running)} then 1 end)`.mapWith(
          Number,
        ),
      scheduledAuditId: sql<
        string | null
      >`max(case when ${and(project, scheduled)} then ${audits.id} end)`,
    })
    .from(audits)
    .innerJoin(projects, eq(audits.projectId, projects.id))
    .where(eq(projects.organizationId, organizationId));
  return usage;
}

async function countRunningAudits() {
  const [row] = await db
    .select({ active: count() })
    .from(audits)
    .where(eq(audits.status, AuditStatus.Running));
  return row.active;
}

async function hasAuditInOrganization(organizationId: string) {
  const rows = await db
    .select({ id: audits.id })
    .from(audits)
    .innerJoin(projects, eq(audits.projectId, projects.id))
    .where(eq(projects.organizationId, organizationId))
    .limit(1);
  return rows.length > 0;
}

async function getLighthouseResultById(input: {
  lighthouseResultId: string;
  projectId: string;
}) {
  const lighthouse = await db.query.auditLighthouseResults.findFirst({
    where: eq(auditLighthouseResults.id, input.lighthouseResultId),
  });

  if (!lighthouse) {
    return null;
  }

  const [parentAudit, page] = await Promise.all([
    db.query.audits.findFirst({
      where: and(
        eq(audits.id, lighthouse.auditId),
        eq(audits.projectId, input.projectId),
      ),
    }),
    db.query.auditPages.findFirst({
      where: eq(auditPages.id, lighthouse.pageId),
    }),
  ]);

  if (!parentAudit) {
    return null;
  }

  return {
    lighthouse,
    page,
    audit: parentAudit,
  };
}

async function deleteAuditForProject(auditId: string, projectId: string) {
  await db
    .delete(audits)
    .where(and(eq(audits.id, auditId), eq(audits.projectId, projectId)));
}

export const AuditRepository = {
  schedules: AuditScheduleQueries,
  createAudit,
  updateAuditStart,
  updateAuditProgress,
  completeAudit,
  failAudit,
  getAuditForWorkflow,
  insertCrawledBatch,
  insertIssues,
  insertLighthouseResults,
  getAuditForProject,
  getLatestAuditForProject,
  getPagesForAudit,
  countPagesByFetchClass,
  hasPagesForAudit,
  getAuditsByProject,
  getAuditUsageForOrganization,
  countRunningAudits,
  hasAuditInOrganization,
  getLighthouseResultById,
  deleteAuditForProject,
} as const;
