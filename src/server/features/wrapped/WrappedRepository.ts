import { sumBy } from "remeda";
import {
  and,
  count,
  eq,
  gte,
  inArray,
  sql,
  sum,
  type AnyColumn,
} from "drizzle-orm";
import { db } from "@/db";
import {
  aiRuns,
  audits,
  rankCheckRuns,
  reports,
  savedKeywords,
  userOnboardingAnswers,
} from "@/db/schema";
import { AuditStatus } from "@/shared/audit-status";

// The first 10 characters of a timestamp column: its day, in both dialects'
// formats ("2026-06-15 17:00:00" and "2026-06-15T17:00:00.000Z").
function dayOf(column: AnyColumn) {
  return sql<string>`substr(${column}, 1, 10)`;
}

/** What the project's team did in OpenSEO since `sinceDate` (YYYY-MM-DD,
 *  which sorts before any timestamp on that day in both dialects), counted
 *  per day. */
async function getActivity(projectId: string, sinceDate: string) {
  const auditDay = dayOf(audits.startedAt);
  const rankDay = dayOf(rankCheckRuns.startedAt);
  const aiDay = dayOf(aiRuns.createdAt);
  const reportDay = dayOf(reports.createdAt);
  const keywordDay = dayOf(savedKeywords.createdAt);
  const [auditRows, rankRows, aiRows, reportRows, keywordRows] =
    await Promise.all([
      db
        .select({
          day: auditDay,
          count: count(),
          pagesCrawled: sum(audits.pagesCrawled),
        })
        .from(audits)
        .where(
          and(
            eq(audits.projectId, projectId),
            eq(audits.status, AuditStatus.Completed),
            gte(audits.startedAt, sinceDate),
          ),
        )
        .groupBy(auditDay),
      db
        .select({ day: rankDay, count: count() })
        .from(rankCheckRuns)
        .where(
          and(
            eq(rankCheckRuns.projectId, projectId),
            eq(rankCheckRuns.status, "completed"),
            gte(rankCheckRuns.startedAt, sinceDate),
          ),
        )
        .groupBy(rankDay),
      db
        .select({ day: aiDay, count: count() })
        .from(aiRuns)
        .where(
          and(
            eq(aiRuns.projectId, projectId),
            inArray(aiRuns.status, ["completed", "partial"]),
            gte(aiRuns.createdAt, sinceDate),
          ),
        )
        .groupBy(aiDay),
      db
        .select({ day: reportDay, count: count() })
        .from(reports)
        .where(
          and(
            eq(reports.projectId, projectId),
            gte(reports.createdAt, sinceDate),
          ),
        )
        .groupBy(reportDay),
      db
        .select({ day: keywordDay, count: count() })
        .from(savedKeywords)
        .where(
          and(
            eq(savedKeywords.projectId, projectId),
            gte(savedKeywords.createdAt, sinceDate),
          ),
        )
        .groupBy(keywordDay),
    ]);
  const days = new Map<string, number>();
  for (const row of [
    ...auditRows,
    ...rankRows,
    ...aiRows,
    ...reportRows,
    ...keywordRows,
  ])
    days.set(row.day, (days.get(row.day) ?? 0) + row.count);
  return {
    audits: total(auditRows),
    // SUM comes back as a string (or null with no rows) on both dialects.
    pagesCrawled: sumBy(auditRows, (row) => Number(row.pagesCrawled ?? 0)),
    rankChecks: total(rankRows),
    aiChecks: total(aiRows),
    reports: total(reportRows),
    savedKeywords: total(keywordRows),
    /** Actions per day, for the days that had any. */
    days: Object.fromEntries(days),
  };
}

function total(rows: Array<{ count: number }>) {
  return sumBy(rows, (row) => row.count);
}

async function hasSeen(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ seenAt: userOnboardingAnswers.seoWrappedSeenAt })
    .from(userOnboardingAnswers)
    .where(eq(userOnboardingAnswers.userId, userId))
    .limit(1);
  return Boolean(row?.seenAt);
}

// COALESCE keeps the first time, so a second tab or device changes nothing.
async function markSeen(userId: string, organizationId: string) {
  const now = new Date().toISOString();
  await db
    .insert(userOnboardingAnswers)
    .values({
      userId,
      organizationId,
      seoWrappedSeenAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userOnboardingAnswers.userId,
      set: {
        seoWrappedSeenAt: sql`coalesce(${userOnboardingAnswers.seoWrappedSeenAt}, ${now})`,
        updatedAt: now,
      },
    });
}

export const WrappedRepository = { getActivity, hasSeen, markSeen };
