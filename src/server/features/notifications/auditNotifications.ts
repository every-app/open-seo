import {
  aliasedTable,
  and,
  countDistinct,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  lt,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { getDatabaseProvider } from "@/db/provider";
import { sort } from "remeda";
import { auditIssues, auditPages, audits, notifications } from "@/db/schema";
import { parseAuditConfig } from "@/server/lib/audit/types";
import {
  type AuditIssueType,
  CRAWL_STOP_ISSUE_TYPES,
} from "@/shared/audit-issues";
import { AuditStatus } from "@/shared/audit-status";
import { NotificationKind } from "@/shared/notifications";

function scope(raw: string) {
  const config = parseAuditConfig(raw);
  if (!config) return null;
  return JSON.stringify([
    config.pathPrefix,
    config.maxPages,
    config.renderJavaScript,
    config.crawlerCredentialId,
    sort(config.excludePaths ?? [], (a, b) => a.localeCompare(b)),
  ]);
}

const HISTORY_PAGE_SIZE = 25;
const MAX_HISTORY_PAGES = 4;

async function previousAudit(projectId: string, auditId: string) {
  const completed = and(
    eq(audits.projectId, projectId),
    eq(audits.status, AuditStatus.Completed),
  );
  // Time, rate and credit stops disqualify either side of the comparison.
  // Count those runs against the lookback too, so a long partial history is bounded.
  const fields = {
    id: audits.id,
    config: audits.config,
    completedAt: audits.completedAt,
    stopped: exists(
      db
        .select({ id: auditIssues.id })
        .from(auditIssues)
        .where(
          and(
            eq(auditIssues.auditId, audits.id),
            inArray(
              auditIssues.issueType,
              CRAWL_STOP_ISSUE_TYPES.filter(
                (type) => type !== "crawl-page-limit",
              ),
            ),
          ),
        ),
    ).mapWith(Boolean),
  };
  const [current] = await db
    .select({ ...fields, startUrl: audits.startUrl })
    .from(audits)
    .where(and(completed, eq(audits.id, auditId)));
  if (!current?.completedAt || current.stopped) return;
  const currentScope = scope(current.config);
  if (!currentScope) return;

  // Keep the query boundary in the same order as the cursor, including ties.
  let completedAt = current.completedAt;
  let id = auditId;
  for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
    const runs = await db
      .select(fields)
      .from(audits)
      .where(
        and(
          completed,
          eq(audits.startUrl, current.startUrl),
          or(
            lt(audits.completedAt, completedAt),
            and(eq(audits.completedAt, completedAt), lt(audits.id, id)),
          ),
        ),
      )
      .orderBy(desc(audits.completedAt), desc(audits.id))
      .limit(HISTORY_PAGE_SIZE);
    const match = runs.find(
      (run) => !run.stopped && scope(run.config) === currentScope,
    );
    if (match) return match.id;
    const last = runs.at(-1);
    if (runs.length < HISTORY_PAGE_SIZE || !last?.completedAt) return;
    completedAt = last.completedAt;
    id = last.id;
  }
}

const before = aliasedTable(auditPages, "before_page");
const priorIssue = aliasedTable(auditIssues, "prior_issue");
const priorTarget = aliasedTable(auditPages, "prior_target");

function targetWasHealthy(previousId: string) {
  // Each broken link stores the normalized destination in its issue details.
  // A missing destination on a page-limited crawl proves nothing.
  const url =
    getDatabaseProvider() === "postgres"
      ? sql<string>`${auditIssues.detailsJson}::json ->> 'targetUrl'`
      : sql<string>`json_extract(${auditIssues.detailsJson}, '$.targetUrl')`;
  return exists(
    db
      .select({ id: priorTarget.id })
      .from(priorTarget)
      .where(
        and(
          eq(priorTarget.auditId, previousId),
          eq(priorTarget.url, url),
          eq(priorTarget.fetchClass, "ok"),
          gte(priorTarget.statusCode, 200),
          lt(priorTarget.statusCode, 300),
        ),
      ),
  );
}

async function changes(auditId: string, previousId: string) {
  // Only compare pages we could read on both runs. In particular an absent
  // URL on either side of a page limit isn't evidence that anything changed.
  const comparable = and(
    eq(before.auditId, previousId),
    eq(before.url, auditPages.url),
    eq(before.fetchClass, "ok"),
    gte(before.statusCode, 200),
    lt(before.statusCode, 300),
  );
  const current = and(
    eq(auditPages.auditId, auditId),
    eq(auditPages.fetchClass, "ok"),
  );
  const types: AuditIssueType[] = [
    "server-error",
    "missing-title",
    "broken-internal-link",
  ];
  const [{ eligible, noindex }] = await db
    .select({
      eligible: countDistinct(auditPages.id),
      noindex: countDistinct(auditIssues.pageId),
    })
    .from(auditPages)
    .innerJoin(before, comparable)
    .leftJoin(
      auditIssues,
      and(
        eq(auditIssues.pageId, auditPages.id),
        eq(auditIssues.issueType, "noindex-page"),
      ),
    )
    .where(
      and(
        current,
        eq(before.isIndexable, true),
        gte(auditPages.statusCode, 200),
        lt(auditPages.statusCode, 300),
        or(eq(auditPages.isIndexable, true), isNotNull(auditIssues.id)),
      ),
    );
  if (noindex >= 5 && noindex * 10 >= eligible) types.push("noindex-page");

  // A page with many broken targets is one affected page. Group inside
  // the database so a large crawl doesn't fill the workflow's heap.
  const newlyBrokenLink = and(
    eq(auditIssues.issueType, "broken-internal-link"),
    or(isNotNull(before.contentHash), isNotNull(before.title)),
    targetWasHealthy(previousId),
  );
  const newPageIssue = and(
    or(
      eq(auditIssues.issueType, "server-error"),
      and(
        eq(auditIssues.issueType, "noindex-page"),
        eq(before.isIndexable, true),
      ),
      and(eq(auditIssues.issueType, "missing-title"), isNotNull(before.title)),
    ),
    notExists(
      db
        .select({ id: priorIssue.id })
        .from(priorIssue)
        .where(
          and(
            eq(priorIssue.pageId, before.id),
            eq(priorIssue.issueType, auditIssues.issueType),
          ),
        ),
    ),
  );
  const newIssue = and(
    current,
    eq(auditIssues.auditId, auditId),
    inArray(auditIssues.issueType, types),
    or(newlyBrokenLink, newPageIssue),
  );
  const [summary] = await db
    .select({
      affectedPages: countDistinct(auditPages.id),
      kinds: countDistinct(auditIssues.issueType),
      issueType: sql<string>`min(${auditIssues.issueType})`,
    })
    .from(auditIssues)
    .innerJoin(auditPages, eq(auditPages.id, auditIssues.pageId))
    .innerJoin(before, comparable)
    .where(newIssue);
  return {
    affectedPages: summary.affectedPages,
    issueType:
      summary.kinds === 1
        ? types.find((type) => type === summary.issueType)
        : null,
  };
}

export async function notifyAuditChanges(projectId: string, auditId: string) {
  const previousAuditId = await previousAudit(projectId, auditId);
  if (!previousAuditId) return;
  const result = await changes(auditId, previousAuditId);
  if (!result.affectedPages) return;
  await db
    .insert(notifications)
    .values({
      id: crypto.randomUUID(),
      kind: NotificationKind.Audit,
      projectId,
      auditId,
      previousAuditId,
      ...result,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing();
}
