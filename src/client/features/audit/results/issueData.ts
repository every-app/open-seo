import { useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { sort } from "remeda";
import {
  getIssueDescriptor,
  ISSUE_SEVERITY_ORDER,
  type IssueSeverity,
} from "@/shared/audit-issues";
import { getAuditIssues } from "@/serverFunctions/audit";
import { AUDIT_ROWS_MAX_PAGE_SIZE } from "@/types/schemas/audit";
import type {
  AuditIssueRow,
  AuditResultsData,
} from "@/client/features/audit/results/types";
import {
  extractHostname,
  extractPathname,
} from "@/client/features/audit/shared";

export type AuditRef = { projectId: string; auditId: string };
type IssueGroupSummary = AuditResultsData["issueGroups"][number];

export type IssueGroup = {
  issueType: string;
  severity: IssueSeverity;
  title: string;
  explanation: string;
  howToFix: string;
  count: number;
};

export function resolveIssueSeverity(issue: {
  issueType: string;
  severity: string;
}): IssueSeverity {
  const descriptor = getIssueDescriptor(issue.issueType);
  if (descriptor) return descriptor.severity;
  return issue.severity === "critical" || issue.severity === "warning"
    ? issue.severity
    : "info";
}

/** Issue types, worst first, then by how many pages they touch. */
export function toIssueGroups(summaries: IssueGroupSummary[]): IssueGroup[] {
  const groups = summaries.map((summary) => {
    const descriptor = getIssueDescriptor(summary.issueType);
    return {
      issueType: summary.issueType,
      severity: resolveIssueSeverity(summary),
      title: descriptor?.title ?? summary.issueType,
      explanation: descriptor?.explanation ?? "",
      howToFix: descriptor?.howToFix ?? "",
      count: summary.count,
    };
  });
  return sort(
    groups,
    (a, b) =>
      ISSUE_SEVERITY_ORDER[a.severity] - ISSUE_SEVERITY_ORDER[b.severity] ||
      b.count - a.count,
  );
}

export function severityCounts(groups: IssueGroup[]) {
  const counts: Record<IssueSeverity, number> = {
    critical: 0,
    warning: 0,
    info: 0,
  };
  for (const group of groups) counts[group.severity] += group.count;
  return counts;
}

const ISSUE_PAGE_SIZE = 50;

/** The pages one issue type affects, 50 at a time. */
export function useIssuePages(ref: AuditRef, issueType: string | null) {
  return useInfiniteQuery({
    queryKey: ["audit-issues", ref, issueType, "paged"],
    enabled: issueType != null,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      getAuditIssues({
        data: {
          ...ref,
          issueType: issueType ?? undefined,
          page: pageParam,
          pageSize: ISSUE_PAGE_SIZE,
        },
      }),
    getNextPageParam: (lastPage, pages) =>
      lastPage.length < ISSUE_PAGE_SIZE ? undefined : pages.length + 1,
  });
}

/** Above this many issues, grouping by page in the browser costs too much. */
const MAX_GROUPED_ISSUES = 10_000;

/**
 * Every issue of the audit, for grouping by page. The server has no per-page
 * issue query, so this pages through all of them (a few requests at most).
 */
function useAllIssues(ref: AuditRef, issueCount: number, enabled: boolean) {
  return useQuery({
    queryKey: ["audit-issues", ref, "all"],
    enabled: enabled && issueCount > 0 && issueCount <= MAX_GROUPED_ISSUES,
    staleTime: Infinity,
    queryFn: async () => {
      const rows: AuditIssueRow[] = [];
      for (let page = 1; ; page += 1) {
        const batch = await getAuditIssues({
          data: { ...ref, page, pageSize: AUDIT_ROWS_MAX_PAGE_SIZE },
        });
        rows.push(...batch);
        if (batch.length < AUDIT_ROWS_MAX_PAGE_SIZE) return rows;
      }
    },
  });
}

/** The rows of one issue type, up to `limit` (every row by default). */
export async function fetchIssueRows(
  ref: AuditRef,
  issueType: string,
  limit = Infinity,
) {
  const pageSize = Math.min(limit, AUDIT_ROWS_MAX_PAGE_SIZE);
  const rows: AuditIssueRow[] = [];
  for (let page = 1; rows.length < limit; page += 1) {
    const batch = await getAuditIssues({
      data: { ...ref, issueType, page, pageSize },
    });
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows.slice(0, limit);
}

export type PageIssues = {
  url: string;
  issues: AuditIssueRow[];
  counts: Record<IssueSeverity, number>;
};

/** Pages with issues, the ones with the most serious problems first. */
function groupByPage(rows: AuditIssueRow[]): PageIssues[] {
  const pages = new Map<string, PageIssues>();
  for (const row of rows) {
    let page = pages.get(row.pageUrl);
    if (!page) {
      page = {
        url: row.pageUrl,
        issues: [],
        counts: { critical: 0, warning: 0, info: 0 },
      };
      pages.set(row.pageUrl, page);
    }
    page.issues.push(row);
    page.counts[resolveIssueSeverity(row)] += 1;
  }
  for (const page of pages.values()) {
    page.issues = sort(
      page.issues,
      (a, b) =>
        ISSUE_SEVERITY_ORDER[resolveIssueSeverity(a)] -
        ISSUE_SEVERITY_ORDER[resolveIssueSeverity(b)],
    );
  }
  return sort(
    [...pages.values()],
    (a, b) =>
      b.counts.critical - a.counts.critical ||
      b.counts.warning - a.counts.warning ||
      b.issues.length - a.issues.length ||
      a.url.localeCompare(b.url),
  );
}

/**
 * A URL as a path when it is on the site's main host, so lists read as a
 * site map; other hosts keep their name.
 */
export function displayPath(url: string, canonicalHost: string) {
  const host = extractHostname(url);
  const path = extractPathname(url);
  return host === canonicalHost ? path : host + path;
}

// AuditRepository is the only writer and always stores JSON.stringify of a
// details object.
const detailsSchema = z.record(z.string(), z.unknown());

function parseDetails(detailsJson: string | null): Record<string, unknown> {
  if (!detailsJson) return {};
  const parsed = detailsSchema.safeParse(JSON.parse(detailsJson));
  return parsed.success ? parsed.data : {};
}

const num = (value: unknown) =>
  typeof value === "number" ? value.toLocaleString("en-US") : null;
const str = (value: unknown) => (typeof value === "string" ? value : null);
const plain = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

type Describe = (
  d: Record<string, unknown>,
  path: (value: unknown) => string | null,
) => string | null;

const textLength: Describe = (d) => {
  const text = str(d.title) ?? str(d.description);
  const rule = d.max != null ? `max ${num(d.max)}` : `min ${num(d.min)}`;
  return (
    [
      text ? `“${text}”` : null,
      d.length != null ? `${num(d.length)} characters, ${rule}` : null,
    ]
      .filter(Boolean)
      .join("\u2002·\u2002") || null
  );
};

const duplicates: Describe = (d, path) => {
  const others = Array.isArray(d.otherUrls)
    ? d.otherUrls.map(path).filter(Boolean)
    : [];
  const count = typeof d.groupSize === "number" ? d.groupSize - 1 : 0;
  if (count <= 0) return null;
  const more = count - others.length;
  return `Same as ${others.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
};

const hops: Describe = (d, path) =>
  Array.isArray(d.hops) ? d.hops.map(path).filter(Boolean).join(" → ") : null;

const words: Describe = (d) =>
  d.wordCount != null ? `${num(d.wordCount)} words` : null;

const httpStatus: Describe = (d) =>
  d.statusCode != null ? `HTTP ${plain(d.statusCode)}` : null;

const crawlStop: Describe = (d) =>
  d.urlsNotCrawled != null
    ? `${num(d.pagesCrawled)} pages crawled, ${num(d.urlsNotCrawled)} found but not crawled`
    : null;

const DESCRIBE: Record<string, Describe> = {
  "title-too-long": textLength,
  "title-too-short": textLength,
  "meta-description-too-long": textLength,
  "meta-description-too-short": textLength,
  "duplicate-title": duplicates,
  "duplicate-meta-description": duplicates,
  "duplicate-content": duplicates,
  "redirect-chain": hops,
  "redirect-loop": hops,
  "thin-content": words,
  "javascript-rendering-suspected": words,
  "server-error": httpStatus,
  "broken-page": httpStatus,
  "blocked-page": httpStatus,
  "rate-limited-page": httpStatus,
  "crawl-page-limit": crawlStop,
  "crawl-rate-limited": crawlStop,
  "crawl-time-limit": crawlStop,
  "crawl-credits-exhausted": crawlStop,
  "broken-internal-link": (d, path) =>
    `Links to ${path(d.targetUrl) ?? "a page"}${d.targetStatus ? ` (${plain(d.targetStatus)})` : ""}`,
  "slow-response": (d) =>
    d.responseTimeMs != null ? `Answered in ${num(d.responseTimeMs)} ms` : null,
  "images-missing-alt": (d) =>
    d.imagesMissingAlt != null
      ? `${num(d.imagesMissingAlt)} of ${num(d.imagesTotal)} images have no alt text`
      : null,
  "multiple-h1": (d) =>
    d.h1Count != null ? `${num(d.h1Count)} H1 headings` : null,
  "deep-page": (d) =>
    d.crawlDepth != null
      ? `${num(d.crawlDepth)} clicks from the start page`
      : null,
  "canonicalized-page": (d, path) =>
    d.canonicalUrl ? `Canonical: ${path(d.canonicalUrl)}` : null,
  "canonical-conflict": (d, path) =>
    `HTML says ${path(d.htmlCanonical)}, the header says ${path(d.headerCanonical)}`,
  "invalid-hreflang": (d) => {
    const values = Array.isArray(d.values)
      ? d.values.map(str).filter((value) => value !== null)
      : [];
    return values.length > 0 ? `Invalid: ${values.join(", ")}` : null;
  },
  "noindex-page": (d) =>
    [
      str(d.robotsMeta) ? `robots meta: ${str(d.robotsMeta)}` : null,
      str(d.xRobotsTag) ? `X-Robots-Tag: ${str(d.xRobotsTag)}` : null,
    ]
      .filter(Boolean)
      .join("\u2002·\u2002") || null,
};

/**
 * One readable line for an issue on a page: the flagged text and its length,
 * the broken link and its status, the redirect hops. Unknown details fall
 * back to "key: value".
 */
export function describeIssue(
  issueType: string,
  detailsJson: string | null,
  canonicalHost: string,
): string | null {
  const d = parseDetails(detailsJson);
  const path = (value: unknown) =>
    typeof value === "string" ? displayPath(value, canonicalHost) : null;
  const describe = DESCRIBE[issueType];
  if (describe) return describe(d, path);
  const entries = Object.entries(d).filter(
    ([, value]) => value !== null && value !== undefined,
  );
  if (entries.length === 0) return null;
  return entries
    .map(
      ([key, value]) =>
        `${key}: ${Array.isArray(value) ? value.map(plain).join(" → ") : plain(value)}`,
    )
    .join("\u2002·\u2002");
}

/** Every issue grouped by page; `tooMany` when the audit is too big for that. */
export function usePagesWithIssues(auditRef: AuditRef, issueCount: number) {
  const query = useAllIssues(auditRef, issueCount, true);
  const pages = useMemo(
    () => (query.data ? groupByPage(query.data) : null),
    [query.data],
  );
  return { query, pages, tooMany: issueCount > MAX_GROUPED_ISSUES };
}

/** Issues per page URL, for the pages table, when the audit is small enough. */
export function useIssueCountsByPage(auditRef: AuditRef, issueCount: number) {
  const { pages } = usePagesWithIssues(auditRef, issueCount);
  return useMemo(
    () =>
      pages ? new Map(pages.map((page) => [page.url, page.counts])) : null,
    [pages],
  );
}
