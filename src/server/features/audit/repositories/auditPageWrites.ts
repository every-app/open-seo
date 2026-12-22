import { getTableColumns } from "drizzle-orm";
import { chunk, omit } from "remeda";
import { excludedValues, rowsPerInsert } from "@/db/bulkInsert";
import { executeInBatches } from "@/db/runBatch";
import { auditLighthouseResults, auditPages } from "@/db/schema";
import { deterministicAuditRowId } from "@/server/lib/audit/ids";
import { insertIssues } from "./auditIssueWrites";
import type { DetectedIssue } from "@/server/lib/audit/issues/page-reporters";
import type {
  CrawledPageResult,
  LighthouseResult,
} from "@/server/lib/audit/types";

/**
 * Persist one crawled sub-batch (pages + per-page issues). Called inside the
 * crawl-chunk Workflow step so results land in the app DB incrementally
 * instead of accumulating in memory until finalize. Link edges go to the
 * audit's scratchpad DO, not here.
 *
 * Idempotent on step retry: callers assign deterministic page ids
 * (deterministicAuditRowId) and issue ids are derived from stable content.
 * Page rows upsert (a retried fetch may legitimately differ — last attempt
 * wins); issues are insert-or-ignore.
 */
export async function insertCrawledBatch(
  auditId: string,
  pages: CrawledPageResult[],
  issues: DetectedIssue[],
) {
  // A page's id comes from its URL. Keep the last copy of a repeated one.
  const rows = [...new Map(pages.map((page) => [page.id, page])).values()].map(
    (page) => ({
      id: page.id,
      auditId,
      url: page.url,
      statusCode: page.statusCode,
      redirectUrl: page.redirectUrl,
      title: page.title,
      metaDescription: page.metaDescription,
      canonicalUrl: page.canonicalUrl,
      robotsMeta: page.robotsMeta,
      xRobotsTag: page.xRobotsTag,
      headerCanonicalUrl: page.headerCanonicalUrl,
      ogTitle: page.ogTitle,
      ogDescription: page.ogDescription,
      ogImage: page.ogImage,
      h1Count: page.h1Count,
      h2Count: page.h2Count,
      h3Count: page.h3Count,
      h4Count: page.h4Count,
      h5Count: page.h5Count,
      h6Count: page.h6Count,
      wordCount: page.wordCount,
      contentHash: page.contentHash,
      imagesTotal: page.imagesTotal,
      imagesMissingAlt: page.imagesMissingAlt,
      internalLinkCount: page.links.filter((l) => l.isInternal).length,
      externalLinkCount: page.links.filter((l) => !l.isInternal).length,
      hasStructuredData: page.hasStructuredData,
      isIndexable: page.isIndexable,
      fetchClass: page.fetchClass,
      crawlDepth: page.crawlDepth,
      inSitemap: page.inSitemap,
      responseTimeMs: page.responseTimeMs,
    }),
  );
  await executeInBatches(chunk(rows, rowsPerInsert(auditPages)), (tx, batch) =>
    tx
      .insert(auditPages)
      .values(batch)
      .onConflictDoUpdate({
        target: auditPages.id,
        set: excludedValues(
          omit(getTableColumns(auditPages), ["id", "auditId"]),
        ),
      }),
  );

  await insertIssues(auditId, issues);
}

export async function insertLighthouseResults(
  auditId: string,
  lighthouseResults: LighthouseResult[],
) {
  const rows = await Promise.all(
    lighthouseResults.map(async (result) => ({
      id: await deterministicAuditRowId(
        auditId,
        result.pageId,
        result.strategy,
      ),
      auditId,
      pageId: result.pageId,
      strategy: result.strategy,
      performanceScore: result.performanceScore,
      accessibilityScore: result.accessibilityScore,
      bestPracticesScore: result.bestPracticesScore,
      seoScore: result.seoScore,
      lcpMs: result.lcpMs,
      cls: result.cls,
      inpMs: result.inpMs,
      ttfbMs: result.ttfbMs,
      errorMessage: result.errorMessage ?? null,
      r2Key: result.r2Key ?? null,
      payloadSizeBytes: result.payloadSizeBytes ?? null,
    })),
  );
  // The persistence step is retryable after its paid provider result has been
  // checkpointed, so repeated writes must stay idempotent.
  await executeInBatches(
    chunk(rows, rowsPerInsert(auditLighthouseResults)),
    (tx, batch) =>
      tx
        .insert(auditLighthouseResults)
        .values(batch)
        .onConflictDoUpdate({
          target: auditLighthouseResults.id,
          set: excludedValues(
            omit(getTableColumns(auditLighthouseResults), ["id", "auditId"]),
          ),
        }),
  );
}
