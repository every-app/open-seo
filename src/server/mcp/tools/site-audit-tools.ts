/* eslint-disable max-lines -- all site-audit MCP tools are intentionally kept in one module */
import { sort, sortBy } from "remeda";
import { z } from "zod";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";
import { AUDIT_LIMITS } from "@/server/features/audit/services/audit-capacity";
import { AuditService } from "@/server/features/audit/services/AuditService";
import {
  getAuditIssueGroups,
  listAuditIssues,
  listAuditLighthouseResults,
  listAuditPages,
} from "@/server/features/audit/repositories/auditResultsQueries";
import { isAuditRenderingAllowed } from "@/server/lib/audit/rendering-policy";
import { parseAuditConfig } from "@/server/lib/audit/types";
import { AppError } from "@/server/lib/errors";
import { readStoredLighthousePayload } from "@/server/lib/lighthousePayload";
import { captureServerEvent } from "@/server/lib/posthog";
import { runAfterResponse } from "@/server/lib/background";
import { getJsonFromR2 } from "@/server/lib/r2";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import {
  AUDIT_ISSUE_TYPES,
  CRAWL_STOP_ISSUE_TYPES,
  getIssueDescriptor,
  ISSUE_SEVERITY_ORDER,
} from "@/shared/audit-issues";
import { PAGE_FETCH_CLASSES } from "@/shared/audit-fetch-class";
import { mcpResponse } from "@/server/mcp/formatters";
import { buildProjectMeta, withSavedResultLink } from "@/server/mcp/context";
import {
  formatMcpCell,
  formatMcpTable,
  type McpTableColumn,
  truncatedCell,
} from "@/server/mcp/table";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { buildPlansUrl, PlansLinkSource } from "@/server/mcp/urls";
import {
  renderingCostText,
  renderingEstimateText,
} from "@/shared/audit-rendering";
import {
  AuditRefusalReason,
  auditRefusalReason,
  AuditStatus,
} from "@/shared/audit-status";
import {
  excludePathsSchema,
  MAX_EXCLUDE_PATHS,
} from "@/shared/audit-exclude-paths";
import {
  auditCrawlScopeSchema,
  extractAuditPathPrefix,
} from "@/shared/audit-scope";
import {
  DEFAULT_AUDIT_PAGES,
  FREE_MAX_AUDIT_PAGES,
  MIN_AUDIT_PAGES,
  PAID_MAX_AUDIT_PAGES,
  RENDERED_CRAWL_TIME_LIMIT_HOURS,
} from "@/shared/audit-limits";
import { auditPagesSortFields } from "@/types/schemas/audit";

const auditIdSchema = z
  .string()
  .optional()
  .describe("Audit ID. If omitted, uses the project's most recent audit.");

async function resolveAudit(projectId: string, auditId?: string) {
  const audit = auditId
    ? await AuditRepository.getAuditForProject(auditId, projectId)
    : await AuditRepository.getLatestAuditForProject(projectId);
  if (!audit) {
    throw new AppError(
      "NOT_FOUND",
      auditId
        ? `Audit ${auditId} not found in this project.`
        : "No audits exist for this project yet. Start one with run_site_audit.",
    );
  }
  return audit;
}

function auditPath(projectId: string, auditId: string) {
  return `/p/${projectId}/audit?auditId=${auditId}`;
}

type AuditRow = Awaited<ReturnType<typeof resolveAudit>>;

/**
 * What to tell an agent about an audit the site refused before the crawler
 * read a page: what refused it and the one thing that gets through. On
 * Shopify that is rendering, so the reply carries the exact call to make.
 */
async function describeRefusedAudit(audit: AuditRow) {
  const config = parseAuditConfig(audit.config);
  const reason = auditRefusalReason(
    await AuditRepository.countPagesByFetchClass(audit.id),
  );
  const header = `Audit ${audit.id} (${audit.startUrl}): refused.`;
  if (reason === AuditRefusalReason.BotProtection) {
    return `${header} The site's bot protection blocked the crawler before it read a page, so there are no results. ${AUDIT_ISSUE_TYPES["blocked-page"].howToFix}`;
  }
  if (config?.sitePlatform !== "shopify") {
    return `${header} The site rate limited the crawler (429 Too Many Requests) before it read a page, so there are no results. ${AUDIT_ISSUE_TYPES["rate-limited-page"].howToFix}`;
  }
  if (config.renderJavaScript) {
    return `${header} Shopify refused the crawler (429 Too Many Requests) and rendering could not read the pages either, so there are no results. No setting fixes this; a later run may get through.`;
  }
  const refused = `${header} Shopify refused the crawler (429 Too Many Requests) before it read a page, so there are no results.`;
  if (!(await isAuditRenderingAllowed())) {
    return `${refused} A later run may get through.`;
  }
  const rerunScope = config.pathPrefix
    ? 'scope "subfolder"'
    : extractAuditPathPrefix(audit.startUrl)
      ? 'scope "domain"'
      : null;
  const rerunArgs = [
    `projectId "${audit.projectId}"`,
    `url "${audit.startUrl}"`,
    rerunScope,
    `maxPages ${config.maxPages}`,
    "renderJavaScript true",
    config.excludePaths?.length
      ? `excludePaths ${JSON.stringify(config.excludePaths)}`
      : null,
    config.lighthouseStrategy === "none" ? null : "runLighthouse true",
  ].filter((arg) => arg !== null);
  // Only hosted plans pay for rendering, so only they are told a price.
  const cost = (await isHostedServerAuthMode())
    ? ` ${renderingCostText(config.maxPages)}`
    : "";
  return `${refused} Waiting or a crawler-access signature does not change this. Start it again with renderJavaScript: true, which loads pages in a browser: run_site_audit with ${rerunArgs.join(", ")}.${cost}`;
}

// ─── run_site_audit ──────────────────────────────────────────────────────────

const runInputSchema = {
  projectId: projectIdSchema,
  url: z.string().min(1).max(2048).describe("Start URL to crawl."),
  scope: auditCrawlScopeSchema
    .optional()
    .describe(
      "Crawl scope: 'domain' (the whole hostname, without subdomains) or 'subfolder' (only the entered path and pages under it; requires a path on url). Defaults to 'domain' for root URLs and 'subfolder' when url has a path.",
    ),
  maxPages: z
    .number()
    .int()
    .optional()
    .describe(
      `Page budget for the crawl (default ${DEFAULT_AUDIT_PAGES}). A crawl covers ${MIN_AUDIT_PAGES} to ${PAID_MAX_AUDIT_PAGES.toLocaleString("en-US")} pages, and free plans at most ${FREE_MAX_AUDIT_PAGES}: a budget outside the account's range runs at its nearest end and the reply says so.`,
    ),
  renderJavaScript: z
    .boolean()
    .optional()
    .describe(
      `Render JavaScript before auditing, for sites whose content or links load client-side or whose bot protection blocks the plain crawler, or a Shopify store that refuses the plain crawler. Slower. On hosted plans, for 100 pages: ${renderingEstimateText(100)} Hosted plans hold that amount until the audit ends; an account that cannot cover it is refused. A hosted rendered crawl stops after ${RENDERED_CRAWL_TIME_LIMIT_HOURS} hours. Default false.`,
    ),
  excludePaths: excludePathsSchema
    .optional()
    .describe(
      `Paths to leave out of the audit, up to ${MAX_EXCLUDE_PATHS}. Each is matched against the URL's path and query string from the start, like a robots.txt Disallow rule: "/blog/" skips everything under /blog/, "*" matches any characters ("/*/print", "/*?sort="), and a trailing "$" pins the end ("/*.pdf$"). No regex. Excluded URLs are not fetched, do not count against maxPages, and are left out of pages and issues; links to them are not checked, and the orphan-page check is skipped because links from excluded pages are unknown. The start URL must not match.`,
    ),
  runLighthouse: z
    .boolean()
    .optional()
    .describe(
      "Run Lighthouse on a sample of up to 10 representative pages (default false — it adds several minutes of wall-clock time). Pass true only when the user wants performance/Core Web Vitals detail.",
    ),
} as const;

type RunArgs = z.infer<z.ZodObject<typeof runInputSchema>>;

export const runSiteAuditTool = {
  name: "run_site_audit",
  config: {
    title: "Run site audit",
    description:
      "Start a site audit: crawls the site (robots.txt-aware, same-origin) and checks every page for SEO issues such as broken links, duplicate or missing titles and descriptions, redirect chains, orphan pages, canonical problems, and thin content. Optionally runs Lighthouse on a sample of pages. Pass scope: 'subfolder' (the default when url has a path) to stay inside that folder, or 'domain' to crawl the whole hostname. Pass excludePaths to leave sections of the site out. If the site rate limits the crawler it slows down and retries; pages it still cannot read are flagged as blocked or rate-limited. Shopify stores often refuse the plain crawler on every request: get_audit_status says so when it happens, and running again with renderJavaScript: true gets through. The audit runs in the background: poll get_audit_status, then read the findings with get_audit_issues. To read what a few pages say rather than check a site for issues, use crawl_website or scrape_page.",
    inputSchema: runInputSchema,
    outputSchema: z
      .object({
        // Expected refusal responses (for example, account audit capacity)
        // do not start an audit and therefore have no id.
        auditId: z.string().optional(),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: RunArgs, context) => {
    // Default OFF for agent calls: Lighthouse turns a 1-2 minute crawl into a
    // many-minute wait, which chat agents handle badly. The app UI passes its
    // own explicit lighthouseStrategy, so this default only governs agents.
    const lighthouseStrategy = (args.runLighthouse ?? false) ? "auto" : "none";
    const limitTier = await AuditService.resolveAuditLimitTier(context.billing);
    // A budget outside the account's range runs at its nearest end instead
    // of failing, and the reply says so. The app's launch form keeps its
    // refusal.
    const requestedPages = args.maxPages ?? DEFAULT_AUDIT_PAGES;
    const maxPages = Math.max(
      MIN_AUDIT_PAGES,
      Math.min(requestedPages, AUDIT_LIMITS[limitTier].maxPagesPerAudit),
    );
    let auditId: string;
    let pathPrefix: string | null;
    try {
      ({ auditId, pathPrefix } = await AuditService.startAudit({
        actorUserId: context.auth.userId,
        billingCustomer: context.billing,
        projectId: args.projectId,
        startUrl: args.url,
        scope: args.scope,
        maxPages,
        lighthouseStrategy,
        limitTier,
        renderJavaScript: args.renderJavaScript,
        excludePaths: args.excludePaths,
      }));
    } catch (error) {
      // Expected refusals become readable answers instead of protocol errors:
      // no audit started, so there is no auditId to report.
      if (
        error instanceof AppError &&
        error.code === "AUDIT_ALREADY_RUNNING" &&
        error.details?.auditId
      ) {
        const running = error.details.auditId;
        return mcpResponse({
          structuredContent: {},
          text: `Scheduled audit ${running} is running. Check get_audit_status before starting another.`,
          meta: buildProjectMeta(
            context,
            args.projectId,
            auditPath(args.projectId, running),
          ),
        });
      }
      const refusalText =
        error instanceof AppError && error.code === "AUDIT_CAPACITY_REACHED"
          ? "Audit capacity reached for this account. list_site_audits shows a project's audits, and delete_site_audit frees capacity, but deleting permanently removes an audit's results and needs an owner or admin. Confirm with the user which audit to delete, then try again."
          : error instanceof AppError && error.code === "AUDIT_ALREADY_RUNNING"
            ? "This account is at its limit of concurrently running audits. Poll get_audit_status until one finishes, then try again."
            : // startAudit refuses only rendering with FORBIDDEN; its message
              // says why and what to do instead.
              error instanceof AppError &&
                error.code === "FORBIDDEN" &&
                args.renderJavaScript
              ? error.message
              : null;
      if (refusalText) {
        return mcpResponse({
          structuredContent: {},
          text: refusalText,
          meta: buildProjectMeta(
            context,
            args.projectId,
            `/p/${args.projectId}/audit`,
          ),
        });
      }
      throw error;
    }

    await runAfterResponse(
      captureServerEvent({
        distinctId: context.auth.userId,
        event: "site_audit:start",
        organizationId: context.auth.organizationId,
        properties: {
          project_id: args.projectId,
          max_pages: maxPages,
          requested_max_pages: requestedPages,
          run_lighthouse: lighthouseStrategy !== "none",
          source: "mcp",
        },
      }),
    );

    const capNote =
      maxPages > requestedPages
        ? ` Audits crawl at least ${MIN_AUDIT_PAGES} pages, so this one has a budget of ${maxPages}, not the ${requestedPages} requested.`
        : maxPages < requestedPages
          ? limitTier === "free"
            ? ` Free plan audits are limited to ${maxPages} pages, so this audit covers at most ${maxPages} of the ${requestedPages} requested. Mention this limit when you report the results. Larger audits need a paid OpenSEO plan. Plans and what they include: ${buildPlansUrl(PlansLinkSource.AuditCap)}`
            : ` Audits are limited to ${maxPages.toLocaleString("en-US")} pages, so this audit covers at most ${maxPages.toLocaleString("en-US")} of the ${requestedPages.toLocaleString("en-US")} requested.`
          : "";

    const scopeNote = pathPrefix
      ? ` Crawling only URLs under ${pathPrefix}/.`
      : "";
    const excludeNote = args.excludePaths?.length
      ? ` Skipping URLs that match: ${args.excludePaths.join(", ")}.`
      : "";

    return mcpResponse({
      text: `Audit ${auditId} started for ${args.url}.${scopeNote}${capNote}${excludeNote} Poll get_audit_status until it finishes, then call get_audit_issues for the prioritized issue report (even a failed audit keeps results for every page it crawled).`,
      meta: buildProjectMeta(
        context,
        args.projectId,
        auditPath(args.projectId, auditId),
      ),
      // Clients that read only structured content still see the adjustment.
      structuredContent: {
        auditId,
        ...(capNote && { adjusted: capNote.trim() }),
      },
    });
  }),
};

// ─── get_audit_status ────────────────────────────────────────────────────────

const statusInputSchema = {
  projectId: projectIdSchema,
  auditId: auditIdSchema,
} as const;

type StatusArgs = z.infer<z.ZodObject<typeof statusInputSchema>>;

export const getAuditStatusTool = {
  name: "get_audit_status",
  config: {
    title: "Get site audit status",
    description:
      "Check the progress of a site audit: phase, pages crawled, and Lighthouse progress. Omit auditId for the most recent audit. An audit whose run has died is marked failed; one the site turned away before any page was read is marked refused, with what to do about it. Uses no credits. When the audit has finished, read it with get_audit_issues and get_audit_pages.",
    inputSchema: statusInputSchema,
    outputSchema: z
      .object({
        status: looseObjectOutputSchema,
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: StatusArgs, context) => {
    // getStatus fetches (and self-heals) the audit row itself; only hit the
    // DB here when we need to default to the most recent audit.
    const auditId = args.auditId ?? (await resolveAudit(args.projectId)).id;
    const status = await AuditService.getStatus(auditId, args.projectId);

    const meta = buildProjectMeta(
      context,
      args.projectId,
      auditPath(args.projectId, status.id),
    );
    if (status.status === AuditStatus.Refused) {
      return mcpResponse({
        text: await describeRefusedAudit(
          await resolveAudit(args.projectId, status.id),
        ),
        meta,
        structuredContent: { status: { ...status, crawlStop: null } },
      });
    }

    const lighthouseNote =
      status.lighthouseTotal > 0
        ? `, lighthouse ${status.lighthouseCompleted + status.lighthouseFailed}/${status.lighthouseTotal}`
        : "";
    // A completed audit can still have stopped with URLs left unvisited. Say
    // so here, or "completed" reads as "the whole site".
    const crawlStop =
      status.status === AuditStatus.Completed
        ? (await getAuditIssueGroups(status.id)).find((group) =>
            CRAWL_STOP_ISSUE_TYPES.some((type) => type === group.issueType),
          )?.issueType
        : undefined;
    const partialNote = crawlStop
      ? ` ${getIssueDescriptor(crawlStop)?.title}, so the results cover part of the site.`
      : "";
    // Failed audits keep partial results — point agents at them instead of
    // letting a mid-crawl death read as "no data".
    const scopeNote = status.pathPrefix
      ? ` Scoped to ${status.pathPrefix}/.`
      : "";
    const excludeNote =
      status.excludePaths.length > 0
        ? ` Excluded paths: ${status.excludePaths.join(", ")}.`
        : "";
    const nextStep =
      status.status === AuditStatus.Completed
        ? ` Call get_audit_issues for the issue report${status.lighthouseTotal > 0 ? " and get_audit_lighthouse for the Lighthouse results" : ""}.`
        : status.status === AuditStatus.Failed && status.pagesCrawled > 0
          ? ` The audit stopped early but kept results for the ${status.pagesCrawled} pages it crawled — call get_audit_issues for the partial issue report.`
          : "";
    return mcpResponse({
      text: `Audit ${status.id} (${status.startUrl}): ${status.status}${status.errorCode ? ` (${status.errorCode})` : ""} — phase ${status.currentPhase}, ${status.pagesCrawled}/${status.pagesTotal} pages${lighthouseNote}.${scopeNote}${excludeNote}${partialNote}${nextStep}`,
      meta,
      structuredContent: {
        status: { ...status, crawlStop: crawlStop ?? null },
      },
    });
  }),
};

// ─── get_audit_issues ────────────────────────────────────────────────────────

// Text-only clients read just the text block, so each issue type renders its
// remediation steps plus a bounded sample of affected URLs. Every URL of every
// type would be a data dump; the per-type count keeps the sample honest.
const ISSUE_SAMPLE_SIZE = 5;

/** Render an issue's parsed details record as ` (statusCode: 404, length: 12)`. */
function formatIssueDetails(details: unknown): string {
  if (typeof details !== "object" || details === null || Array.isArray(details))
    return "";
  const parts = Object.entries(details)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(
      ([key, value]) =>
        `${key}: ${
          Array.isArray(value)
            ? value.map(formatMcpCell).join(" → ")
            : formatMcpCell(value)
        }`,
    );
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

const issuesInputSchema = {
  projectId: projectIdSchema,
  auditId: auditIdSchema,
  severity: z
    .enum(["critical", "warning", "info"])
    .optional()
    .describe("Only return issues of this severity."),
  issueType: z
    .string()
    .optional()
    .describe(
      `Only return issues of this type. One of: ${Object.keys(AUDIT_ISSUE_TYPES).join(", ")}`,
    ),
  page: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(
      "Page of issue rows, 1-based (default 1). Rows are ordered critical first.",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(1_000)
    .optional()
    .describe("Issue rows per page (default 200)."),
} as const;

type IssuesArgs = z.infer<z.ZodObject<typeof issuesInputSchema>>;

export const getAuditIssuesTool = {
  name: "get_audit_issues",
  config: {
    title: "Get site audit issues",
    description:
      "Read the prioritized issue report from a completed site audit. Every issue carries a how_to_fix with concrete remediation steps an agent can act on. Filter by severity or issueType; omit auditId for the most recent audit. Uses no credits. For per-page data on every crawled page, use get_audit_pages.",
    inputSchema: issuesInputSchema,
    outputSchema: z
      .object({
        summary: z.array(looseObjectOutputSchema),
        issues: z.array(looseObjectOutputSchema),
        total: z.number(),
        page: z.number(),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: IssuesArgs, context) => {
    const audit = await resolveAudit(args.projectId, args.auditId);
    const page = args.page ?? 1;
    const limit = args.limit ?? 200;
    // Counts come from a grouped query and rows a page at a time: a large
    // audit has tens of thousands of issue rows.
    const [groups, rows] = await Promise.all([
      getAuditIssueGroups(audit.id),
      listAuditIssues(audit.id, {
        severity: args.severity,
        issueType: args.issueType,
        page,
        pageSize: limit,
      }),
    ]);

    const counts = new Map<string, number>();
    for (const group of groups) {
      if (args.severity && group.severity !== args.severity) continue;
      if (args.issueType && group.issueType !== args.issueType) continue;
      counts.set(
        group.issueType,
        (counts.get(group.issueType) ?? 0) + group.count,
      );
    }
    const total = Array.from(counts.values()).reduce((a, b) => a + b, 0);
    const summary = sort(
      Array.from(counts.entries()).map(([issueType, count]) => {
        const descriptor = getIssueDescriptor(issueType);
        return {
          issueType,
          title: descriptor?.title ?? issueType,
          severity: descriptor?.severity ?? "info",
          count,
        };
      }),
      (a, b) =>
        ISSUE_SEVERITY_ORDER[a.severity] - ISSUE_SEVERITY_ORDER[b.severity] ||
        b.count - a.count,
    );

    const issues = rows.map((row) => {
      const descriptor = getIssueDescriptor(row.issueType);
      return {
        severity: row.severity,
        issueType: row.issueType,
        title: descriptor?.title ?? row.issueType,
        url: row.pageUrl,
        details: row.detailsJson
          ? (JSON.parse(row.detailsJson) as unknown)
          : null,
        howToFix: descriptor?.howToFix ?? null,
      };
    });
    const firstRow = (page - 1) * limit + 1;
    const lastRow = firstRow + issues.length - 1;

    // Sample affected URLs from the returned rows, keyed by issue type; counts
    // still come from `summary`, which covers every matching row.
    const samples = new Map<string, typeof issues>();
    for (const issue of issues) {
      const sample = samples.get(issue.issueType) ?? [];
      if (sample.length < ISSUE_SAMPLE_SIZE) sample.push(issue);
      samples.set(issue.issueType, sample);
    }
    let sampled = false;

    const sections = summary.map((entry) => {
      const shown = samples.get(entry.issueType) ?? [];
      const remaining = entry.count - shown.length;
      if (remaining > 0) sampled = true;
      // A refused audit's lead paragraph already says what to do; the
      // issue's general fix would repeat it or contradict it.
      const howToFix =
        audit.status === AuditStatus.Refused
          ? null
          : getIssueDescriptor(entry.issueType)?.howToFix;
      return [
        `[${entry.severity}] ${entry.title} (${entry.issueType}): ${entry.count} affected page${entry.count === 1 ? "" : "s"}`,
        howToFix ? `  Fix: ${howToFix}` : null,
        ...shown.map(
          (issue) => `  - ${issue.url}${formatIssueDetails(issue.details)}`,
        ),
        // A low-severity type can fall entirely outside this page of rows,
        // leaving counts with no rows to sample from.
        shown.length === 0
          ? `  (no sample URLs on this page of issue rows — filter by issueType or request another page)`
          : remaining > 0
            ? `  …and ${remaining} more affected URL${remaining === 1 ? "" : "s"} in this issue.`
            : null,
      ]
        .filter((line) => line !== null)
        .join("\n");
    });

    const text =
      total === 0
        ? args.severity || args.issueType
          ? `No issues found for audit ${audit.id} matching the given filters.`
          : audit.status === AuditStatus.Running
            ? `Audit ${audit.id} is still running; issues are recorded when it finishes. Poll get_audit_status.`
            : audit.status === AuditStatus.Failed && audit.pagesCrawled === 0
              ? `Audit ${audit.id} failed before crawling any pages, so it has no results. get_audit_status shows the error; call run_site_audit to try again.`
              : `Audit ${audit.id} found no issues across ${audit.pagesCrawled} crawled page${audit.pagesCrawled === 1 ? "" : "s"}.`
        : [
            // A refused audit's one issue is the refusal itself; lead with
            // what happened and the fix instead of an issue count.
            audit.status === AuditStatus.Refused
              ? await describeRefusedAudit(audit)
              : `Audit ${audit.id} (${audit.startUrl}): ${total} issues across ${summary.length} issue type${summary.length === 1 ? "" : "s"}.`,
            ...sections,
            sampled
              ? `Up to ${ISSUE_SAMPLE_SIZE} affected URLs are listed per issue type — open the audit in the dashboard for the full list.`
              : null,
            issues.length === 0
              ? `Page ${page} has no issue rows; there are ${total} in total.`
              : lastRow < total
                ? `Structured issue rows ${firstRow}–${lastRow} of ${total} are returned, critical first; call again with page ${page + 1} for the next ${limit}.`
                : null,
          ]
            .filter((block) => block !== null)
            .join("\n\n");

    const path = auditPath(args.projectId, audit.id);
    // A running audit, or one that crawled nothing, has no results to open.
    const hasResults =
      audit.status !== AuditStatus.Running && audit.pagesCrawled > 0;
    return mcpResponse({
      text: hasResults ? withSavedResultLink(text, context, path) : text,
      meta: buildProjectMeta(context, args.projectId, path),
      structuredContent: { summary, issues, total, page },
    });
  }),
};

// ─── get_audit_pages ─────────────────────────────────────────────────────────

const pagesInputSchema = {
  projectId: projectIdSchema,
  auditId: auditIdSchema,
  fetchClass: z
    .enum(PAGE_FETCH_CLASSES)
    .optional()
    .describe(
      'Filter by fetch outcome ("blocked" = the site\'s bot protection challenged the crawler; "rate_limited" = a 429 prevented the crawler from reading the page).',
    ),
  statusCode: z
    .number()
    .int()
    .optional()
    .describe("Filter by exact HTTP status code."),
  urlContains: z
    .string()
    .max(200)
    .optional()
    .describe("Filter to URLs containing this text (case-insensitive)."),
  minWords: z.number().int().min(0).optional().describe("Minimum word count."),
  maxWords: z.number().int().min(0).optional().describe("Maximum word count."),
  minResponseMs: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Minimum response time in ms."),
  maxResponseMs: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Maximum response time in ms."),
  missingAlt: z
    .boolean()
    .optional()
    .describe(
      "true: only pages with images missing alt text; false: only pages without.",
    ),
  sort: z
    .enum(auditPagesSortFields)
    .optional()
    .describe(
      'Sort column (default "url"; "images" sorts by images missing alt text). Blank values sort last.',
    ),
  order: z.enum(["asc", "desc"]).optional().describe('Default "asc".'),
  page: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Page of results, 1-based (default 1)."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(1_000)
    .optional()
    .describe("Pages per result page (default 100)."),
} as const;

type PagesArgs = z.infer<z.ZodObject<typeof pagesInputSchema>>;

type AuditPageRow = Awaited<ReturnType<typeof listAuditPages>>["rows"][number];

const PAGE_COLUMNS: McpTableColumn<AuditPageRow>[] = [
  { header: "url", value: (page) => page.url },
  { header: "status", value: (page) => page.statusCode },
  { header: "fetch", value: (page) => page.fetchClass },
  { header: "title", value: (page) => page.title, format: truncatedCell(70) },
  {
    header: "description",
    value: (page) => page.metaDescription,
    format: truncatedCell(90),
  },
  { header: "words", value: (page) => page.wordCount },
  { header: "indexable", value: (page) => page.isIndexable },
  { header: "depth", value: (page) => page.crawlDepth },
  { header: "in sitemap", value: (page) => page.inSitemap },
  { header: "internal links", value: (page) => page.internalLinkCount },
  { header: "ms", value: (page) => page.responseTimeMs },
  { header: "redirect", value: (page) => page.redirectUrl },
];

export const getAuditPagesTool = {
  name: "get_audit_pages",
  config: {
    title: "Get site audit pages",
    description:
      "List the pages a site audit crawled, with per-page SEO data: status, title, description, word count, indexability, crawl depth, and link counts. Filter and sort the rows; omit auditId for the most recent audit. Uses no credits. For the prioritized problems and how to fix them, use get_audit_issues.",
    inputSchema: pagesInputSchema,
    outputSchema: z
      .object({
        pages: z.array(looseObjectOutputSchema),
        total: z.number(),
        page: z.number(),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: PagesArgs, context) => {
    const audit = await resolveAudit(args.projectId, args.auditId);
    const page = args.page ?? 1;
    const limit = args.limit ?? 100;
    // Filtered, sorted and paged in SQL: an audit can hold 10,000 pages.
    const { rows: pages, totalCount: total } = await listAuditPages(audit.id, {
      page,
      pageSize: limit,
      sort: args.sort ?? "url",
      order: args.order ?? "asc",
      status: "all",
      fetchClass: args.fetchClass ?? "all",
      statusCode: args.statusCode,
      urlContains: args.urlContains,
      minWords: args.minWords,
      maxWords: args.maxWords,
      minResponseMs: args.minResponseMs,
      maxResponseMs: args.maxResponseMs,
      missingAlt:
        args.missingAlt === undefined ? "all" : args.missingAlt ? "yes" : "no",
    });

    const firstRow = (page - 1) * limit + 1;
    const lastRow = firstRow + pages.length - 1;
    const header = `Audit ${audit.id}: ${total} page${total === 1 ? "" : "s"}${
      pages.length > 0 && (page > 1 || lastRow < total)
        ? ` (showing ${firstRow}–${lastRow}${lastRow < total ? `; call again with page ${page + 1} for more, or narrow with filters` : ""})`
        : ""
    }.`;
    const text =
      pages.length === 0
        ? `${header}\n${total > 0 ? `Page ${page} is past the last page.` : "No crawled pages match these filters."}`
        : `${header}\n${formatMcpTable(pages, PAGE_COLUMNS)}`;

    return mcpResponse({
      text,
      meta: buildProjectMeta(
        context,
        args.projectId,
        auditPath(args.projectId, audit.id),
      ),
      structuredContent: { pages, total, page },
    });
  }),
};

// ─── get_audit_lighthouse ────────────────────────────────────────────────────

// Lighthouse names up to ten resources per issue, some with long DOM paths.
// Each issue keeps a short sample so one page's result stays a size clients
// can read; itemCount says how many there were.
const LIGHTHOUSE_ITEM_SAMPLE_SIZE = 3;
const lighthouseItemCell = truncatedCell(200);

const lighthouseInputSchema = {
  projectId: projectIdSchema,
  auditId: auditIdSchema,
  url: z
    .string()
    .max(2048)
    .optional()
    .describe(
      "A tested page's URL, exactly as the results list it. Returns that page's result for one device, with the issues Lighthouse found.",
    ),
  device: z
    .enum(["mobile", "desktop"])
    .optional()
    .describe(
      "Only return this device's results. With url, defaults to mobile.",
    ),
} as const;

type LighthouseArgs = z.infer<z.ZodObject<typeof lighthouseInputSchema>>;

type LighthouseRow = Awaited<
  ReturnType<typeof listAuditLighthouseResults>
>[number];

function toLighthouseResult(row: LighthouseRow) {
  return {
    url: row.pageUrl,
    device: row.strategy,
    performanceScore: row.performanceScore,
    accessibilityScore: row.accessibilityScore,
    bestPracticesScore: row.bestPracticesScore,
    seoScore: row.seoScore,
    lcpMs: row.lcpMs,
    cls: row.cls,
    inpMs: row.inpMs,
    ttfbMs: row.ttfbMs,
    error: row.errorMessage,
  };
}

type LighthouseResult = ReturnType<typeof toLighthouseResult>;

const roundedCell = (value: unknown) =>
  typeof value === "number" ? String(Math.round(value)) : "—";

const LIGHTHOUSE_COLUMNS: McpTableColumn<LighthouseResult>[] = [
  { header: "url", value: (result) => result.url },
  { header: "device", value: (result) => result.device },
  { header: "performance", value: (result) => result.performanceScore },
  { header: "accessibility", value: (result) => result.accessibilityScore },
  { header: "best practices", value: (result) => result.bestPracticesScore },
  { header: "seo", value: (result) => result.seoScore },
  { header: "lcp ms", value: (result) => result.lcpMs, format: roundedCell },
  {
    header: "cls",
    value: (result) => result.cls,
    format: (value) => (typeof value === "number" ? value.toFixed(3) : "—"),
  },
  { header: "inp ms", value: (result) => result.inpMs, format: roundedCell },
  { header: "ttfb ms", value: (result) => result.ttfbMs, format: roundedCell },
  { header: "error", value: (result) => result.error },
];

/** The issues Lighthouse found on one tested page, largest savings first. */
async function readLighthouseIssues(row: LighthouseRow) {
  // A failed test stored no report.
  if (!row.r2Key) return { hasIssueDetails: false, issues: [] };
  const { report } = readStoredLighthousePayload(
    await getJsonFromR2(row.r2Key),
  );
  return {
    hasIssueDetails: report.hasIssueDetails,
    issues: report.issues.map((issue) => ({
      ...issue,
      items: issue.items
        .slice(0, LIGHTHOUSE_ITEM_SAMPLE_SIZE)
        .map(lighthouseItemCell),
      itemCount: issue.items.length,
    })),
  };
}

type LighthouseIssues = Awaited<ReturnType<typeof readLighthouseIssues>>;

function formatLighthouseIssues(
  result: LighthouseResult,
  { hasIssueDetails, issues }: LighthouseIssues,
) {
  if (result.error) return `Lighthouse failed on this page: ${result.error}`;
  if (!hasIssueDetails) {
    return "This Lighthouse run was saved without issue details. Run the audit again to see them.";
  }
  if (issues.length === 0) return "Lighthouse found no issues on this page.";
  return [
    `${issues.length} issue${issues.length === 1 ? "" : "s"}, largest savings first:`,
    ...issues.flatMap((issue) => {
      const savings = [
        issue.impactMs ? `${Math.round(issue.impactMs)} ms` : null,
        issue.impactBytes
          ? `${Math.round(issue.impactBytes / 1024)} KiB`
          : null,
      ].filter((part) => part !== null);
      const more = issue.itemCount - issue.items.length;
      return [
        `[${issue.severity}] ${issue.title} (${issue.category})${issue.displayValue ? `: ${issue.displayValue}` : ""}${savings.length > 0 ? `; saves ${savings.join(", ")}` : ""}`,
        ...issue.items.map((item) => `  - ${item}`),
        more > 0 ? `  …and ${more} more.` : null,
      ].filter((line) => line !== null);
    }),
  ].join("\n");
}

export const getAuditLighthouseTool = {
  name: "get_audit_lighthouse",
  config: {
    title: "Get site audit Lighthouse results",
    description:
      "Get the Lighthouse results from a site audit: performance, accessibility, best practices and SEO scores (0–100) plus LCP, CLS, INP and TTFB for each tested page, on mobile and desktop. Pass url for one page's issues, largest savings first, with the resources behind them. Omit auditId for the most recent audit; an audit has results only when it ran with Lighthouse on. Uses no credits. For crawl issues such as broken links and missing titles, use get_audit_issues.",
    inputSchema: lighthouseInputSchema,
    outputSchema: z
      .object({
        auditId: z.string(),
        results: z.array(looseObjectOutputSchema),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: LighthouseArgs, context) => {
    const audit = await resolveAudit(args.projectId, args.auditId);
    const meta = buildProjectMeta(
      context,
      args.projectId,
      auditPath(args.projectId, audit.id),
    );
    const tested = sortBy(
      await listAuditLighthouseResults(audit.id),
      (row) => row.pageUrl ?? "",
      (row) => row.strategy,
    );
    if (tested.length === 0) {
      return mcpResponse({
        text:
          audit.lighthouseTotal === 0
            ? `Audit ${audit.id} ran without Lighthouse, so it has no results. Call list_site_audits to find an audit that ran it, or start one with run_site_audit and runLighthouse: true.`
            : `Audit ${audit.id} has no Lighthouse results yet. get_audit_status shows its progress.`,
        meta,
        structuredContent: {
          auditId: audit.id,
          results: [] satisfies LighthouseResult[],
        },
      });
    }

    if (!args.url) {
      const results = tested
        .filter((row) => !args.device || row.strategy === args.device)
        .map(toLighthouseResult);
      return mcpResponse({
        text: [
          `Audit ${audit.id} (${audit.startUrl}): ${results.length} Lighthouse result${results.length === 1 ? "" : "s"}. Scores are 0–100.${audit.status === AuditStatus.Running ? " The audit is still running, so more results may follow." : ""}`,
          formatMcpTable(results, LIGHTHOUSE_COLUMNS),
          "Pass url to list the issues Lighthouse found on a page.",
        ].join("\n"),
        meta,
        structuredContent: { auditId: audit.id, results },
      });
    }

    // One device per call: a page's two issue lists together can pass the
    // size many clients accept from one tool result.
    const device = args.device ?? "mobile";
    const row = tested.find(
      (candidate) =>
        candidate.pageUrl === args.url && candidate.strategy === device,
    );
    if (!row) {
      const testedUrls = [
        ...new Set(tested.map((candidate) => candidate.pageUrl)),
      ];
      throw new AppError(
        "NOT_FOUND",
        `Lighthouse has no ${device} result for ${args.url} in audit ${audit.id}. It tested: ${testedUrls.join(", ")}.`,
      );
    }
    const report = await readLighthouseIssues(row);
    const result = toLighthouseResult(row);
    const results = [{ ...result, issues: report.issues }];
    return mcpResponse({
      text: [
        `Audit ${audit.id} (${audit.startUrl}): Lighthouse on ${args.url}, ${device}. Scores are 0–100.`,
        formatMcpTable([result], LIGHTHOUSE_COLUMNS),
        formatLighthouseIssues(result, report),
        `Pass device: "${device === "mobile" ? "desktop" : "mobile"}" for the other run of this page.`,
      ].join("\n"),
      meta,
      structuredContent: { auditId: audit.id, results },
    });
  }),
};
