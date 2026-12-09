/**
 * Shared plumbing for the guideline MCP tools.
 */
import { z } from "zod";
import { getIssuesForAudit } from "@/server/features/audit/repositories/auditIssueQueries";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";
import { GuidelineEvaluationRepository } from "@/server/features/audit/repositories/GuidelineEvaluationRepository";
import { parseAuditConfig } from "@/server/lib/audit/types";
import { isAuditRenderingAllowed } from "@/server/lib/audit/rendering-policy";
import { AppError } from "@/server/lib/errors";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { AUDIT_ISSUE_TYPES } from "@/shared/audit-issues";
import { renderingCostText } from "@/shared/audit-rendering";
import { AuditRefusalReason, auditRefusalReason } from "@/shared/audit-status";
import type { RuleJudge } from "@/server/lib/guidelines/judge";
import type {
  PageEvaluation,
  SubmittedFinding,
} from "@/server/lib/guidelines/page-evaluator";
import type { SitePageResult } from "@/server/lib/guidelines/site-evaluator";
import type { SiteFacts } from "@/server/lib/guidelines/site-facts";
import type {
  BwtPageSnapshot,
  EvaluationContext,
} from "@/server/lib/guidelines/evaluator-support";
import {
  CATALOG_VERSION,
  DEFAULT_ENGINES,
  RULES_BY_ID,
  evaluatedEngines,
  ruleIsForEngines,
  rulesForContext,
  type Engine,
  type GuidelineRule,
} from "@/shared/guidelines/catalog";
import { SITE_PATTERN_RULES } from "@/shared/guidelines/judge-map";

export const auditIdSchema = z
  .string()
  .optional()
  .describe("Audit ID. If omitted, uses the project's most recent audit.");

export function auditPath(projectId: string, auditId: string) {
  return `/p/${projectId}/audit?auditId=${auditId}&tab=guidelines`;
}

/** The engines an audit was started to judge against (Google's by default). */
export function auditEngines(audit: { config: string }): Engine[] {
  return (
    parseAuditConfig(audit.config)?.guidelineEngines ?? [...DEFAULT_ENGINES]
  );
}

/**
 * Whether a stored verdict already covers every engine asked for. A page
 * judged for Google only is still open to a caller that asks for Bing.
 */
export function coversEngines(
  storedRuleIds: readonly string[],
  engines: readonly Engine[],
  fallback: readonly Engine[],
): boolean {
  const covered = evaluatedEngines(
    storedRuleIds.map((ruleId) => ({ ruleId })),
    fallback,
  );
  return engines.every((engine) => covered.includes(engine));
}

/** A stored rule result, as the merge below reads it. */
interface StoredResult {
  ruleId: string;
  status: "fail" | "warn" | "unknown";
  severity: GuidelineRule["severity"];
  score: number | null;
  confidence: number | null;
  evidence: string | null;
  reason: string | null;
}

/** "site" for a pattern rule weighed at its full, site-confirmed severity. */
function confirmedLevel(result: {
  ruleId: string;
  severity: GuidelineRule["severity"];
}): "site" | undefined {
  const rule = RULES_BY_ID.get(result.ruleId);
  return rule?.scope === "both" && result.severity === "critical"
    ? "site"
    : undefined;
}

/**
 * A new evaluation with the stored answers of the engines it did not judge
 * kept, so a caller judging Bing's rules does not erase a page's Google
 * verdict (both live in one row per URL). The stored severity of a critical
 * pattern rule says it was confirmed by the site pass, which is the only
 * case where the level changes its weight.
 */
export async function keepOtherEngines(
  evaluation: PageEvaluation,
  stored: readonly StoredResult[],
  engines: readonly Engine[],
  level: "page" | "site" = "page",
): Promise<PageEvaluation> {
  const carried = stored.flatMap((result) => {
    const rule = RULES_BY_ID.get(result.ruleId);
    return rule && !ruleIsForEngines(rule, engines) ? [{ result, rule }] : [];
  });
  if (carried.length === 0) return evaluation;
  const { summarizeEvaluation } =
    await import("@/server/lib/guidelines/page-evaluator");
  return summarizeEvaluation({
    page: { finalUrl: evaluation.url },
    classification: evaluation.classification,
    applicable: [
      ...evaluation.applicableRuleIds.flatMap((id) => {
        const rule = RULES_BY_ID.get(id);
        return rule ? [rule] : [];
      }),
      ...carried.map(({ rule }) => rule),
    ],
    outcomes: [
      ...evaluation.findings.map((finding) => ({
        ...finding,
        level: confirmedLevel(finding),
      })),
      ...carried.map(({ result }) => ({
        ...result,
        level: confirmedLevel(result),
      })),
    ],
    judge: evaluation.judge,
    level,
  });
}

export async function resolveAudit(projectId: string, auditId?: string) {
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

// ─── The whole-site item ────────────────────────────────────────────────────

/** A site finding as an external judge submits it: a page finding plus the clusters it cites. */
interface SubmittedSiteFinding extends SubmittedFinding {
  clusters?: string[];
}

/** The stored audit fields the site inputs are read from. */
interface StoredAudit {
  id: string;
  startUrl: string;
  status: string;
  config: string;
  pagesCrawled: number;
}

/**
 * Whether the stored crawl reached the end of its frontier. The workflow knows
 * this directly; from the database it is "finished, short of its page limit,
 * and not cut off by rate limiting". Anything unclear counts as truncated,
 * which only makes the trust-page answers less strict.
 */
async function storedCrawlCompleted(audit: StoredAudit): Promise<boolean> {
  const maxPages = parseAuditConfig(audit.config)?.maxPages;
  if (audit.status !== "completed" || !maxPages) return false;
  if (audit.pagesCrawled >= maxPages) return false;
  const rateLimited = await getIssuesForAudit(audit.id, {
    issueType: "crawl-rate-limited",
  });
  return rateLimited.length === 0;
}

/**
 * What the MCP tools build the site from, re-read from the stored crawl: the
 * facts themselves are never stored.
 *
 * The homepage's links are gone once the audit is done, so trust pages come
 * from crawled pages only. That makes the answers less strict than the
 * workflow's, never stricter.
 */
export async function loadSiteInputs(
  projectId: string,
  audit: StoredAudit,
  engines: readonly Engine[] = DEFAULT_ENGINES,
) {
  const [{ ProjectContextRepository }, { UrlInspectionRepository }] =
    await Promise.all([
      import("@/server/features/project-context/repositories/ProjectContextRepository"),
      import("@/server/features/gsc/repositories/UrlInspectionRepository"),
    ]);
  const [pages, sections, crawlCompleted, robotsText, gscInspections] =
    await Promise.all([
      GuidelineEvaluationRepository.getSiteInventory(audit.id),
      ProjectContextRepository.listSections(projectId),
      storedCrawlCompleted(audit),
      // The crawl's copy of robots.txt is not stored; Bing's robots rules read
      // it fresh, once per call, and only when Bing is asked for.
      engines.includes("bing") ? fetchRobotsTxt(audit.startUrl) : undefined,
      UrlInspectionRepository.listMonitored(projectId)
        .then((rows) =>
          rows.map((row) => ({
            url: row.url,
            inSitemap: row.inSitemap,
            verdict: row.verdict,
            coverageState: row.coverageState,
          })),
        )
        .catch(() => null),
    ]);
  const businessOverview =
    sections.find((section) => section.key === "business_overview")?.content ??
    null;
  return {
    pages,
    businessOverview,
    crawlCompleted,
    startUrl: audit.startUrl,
    robotsText,
    gscInspections,
  };
}

async function fetchRobotsTxt(startUrl: string): Promise<string | null> {
  const { fetchRobotsTxtText } = await import("@/server/lib/audit/discovery");
  return fetchRobotsTxtText(new URL(startUrl).origin);
}

/**
 * The site facts, keeping cluster membership only for `memberUrls`: the pages
 * this call hands back or stores, the only ones that ask where they sit.
 */
export async function siteFactsFor(
  inputs: Awaited<ReturnType<typeof loadSiteInputs>>,
  memberUrls: Iterable<string>,
): Promise<SiteFacts> {
  const { buildSiteFacts } = await import("@/server/lib/guidelines/site-facts");
  return buildSiteFacts({
    pages: inputs.pages,
    startUrl: inputs.startUrl,
    crawlCompleted: inputs.crawlCompleted,
    businessOverview: inputs.businessOverview,
    memberUrlFilter: new Set(memberUrls),
    robotsText: inputs.robotsText,
    gscInspections: inputs.gscInspections,
  });
}

/**
 * Runs the site evaluator with the caller's answers as its judge.
 *
 * The evaluator decides which rules a judge is asked, and applies the checks
 * every site judge goes through: the evidence must be in the inventory, and a
 * doorway or scaled-content failure must rest on a cluster that looks stamped
 * out. Feeding it the caller's findings keeps the MCP path and the workflow's
 * site judge on one set of rules. With no findings, this is how the batch
 * learns which rules to hand out.
 *
 * Silence is a pass, as the batch told the caller. `notAsked` lists findings
 * on rules the evaluator never put to a judge; they are ignored.
 */
export async function judgeSite({
  facts,
  businessOverview,
  modelId,
  findings,
  engines,
}: {
  facts: SiteFacts;
  businessOverview: string | null;
  modelId: string;
  findings: readonly SubmittedSiteFinding[];
  engines: readonly Engine[];
}) {
  const asked: GuidelineRule[] = [];
  const judge: RuleJudge = {
    name: "mcp",
    modelId,
    judge: (input) => {
      asked.push(...input.rules);
      return Promise.resolve(
        input.rules.map((rule) => {
          const finding = findings.find((f) => f.ruleId === rule.id);
          if (!finding) return { ruleId: rule.id, status: "pass" as const };
          return {
            ruleId: rule.id,
            status: finding.status,
            evidence: finding.evidence?.slice(0, 1000) ?? null,
            reason: finding.reason?.slice(0, 1000) ?? null,
            clusters: finding.clusters ?? null,
          };
        }),
      );
    },
  };
  const { evaluateSite } =
    await import("@/server/lib/guidelines/site-evaluator");
  const evaluation = await evaluateSite({
    facts,
    businessOverview,
    languageJudge: judge,
    engines,
  });
  const askedIds = new Set(asked.map((rule) => rule.id));
  return {
    evaluation,
    asked,
    notAsked: findings
      .map((finding) => finding.ruleId)
      .filter((ruleId) => !askedIds.has(ruleId)),
  };
}

/**
 * How to judge the site item. It restates the site judge's own system prompt
 * (llm-judge.ts) for an agent that never sees it, plus the corroboration
 * guard, so a caller knows why its fail may be stored as a warning.
 */
const SITE_JUDGING_NOTE =
  'Judge this item from its crawl inventory, not page text. Evidence quotes the inventory exactly: URLs, titles, title patterns, section paths, or cluster ids, separated by "; ". Cite every cluster a finding rests on in `clusters`. Templated catalogs of genuinely different items (products, listings, recipes, places with their own content) are not doorways; a pattern is a problem when pages differ only in a swapped word and exist to catch each query. When SITE CONTEXT is given, also check whether large URL sections drift off-topic (PF-W02/PF-W03) or repackage external records without original value (SPAM-11), especially where GSC INDEXING shows high Crawled/Discovered-not-indexed rates. A doorway or scaled-content fail stands when a cited cluster of at least 8 pages has identical text, word counts within 40 words, or >=50% median body overlap across sampled siblings; otherwise it is stored as a warning. When the inventory cannot show the answer, answer unknown.';

/** The whole-site item of a batch, and the rules it asks. */
export async function siteBatchItem(
  facts: SiteFacts,
  businessOverview: string | null,
  engines: readonly Engine[],
) {
  const [{ asked }, { renderSiteState }] = await Promise.all([
    judgeSite({
      facts,
      businessOverview,
      modelId: "mcp",
      findings: [],
      engines,
    }),
    import("@/server/lib/guidelines/judge"),
  ]);
  return {
    rules: asked,
    item: {
      url: facts.sentinelUrl,
      page_type: "site",
      how_to_judge: SITE_JUDGING_NOTE,
      content: renderSiteState(facts, businessOverview),
      rule_ids: asked.map((rule) => rule.id),
    },
  };
}

/** The rule SITE-04 is read off: whether the page names its author. */
const AUTHOR_RULE = "WHO-01";

/**
 * The evaluated pages as `finalizeSite` reads them, to settle SITE-04 from
 * their bylines.
 *
 * Only non-passing rules are stored, so a page with no WHO-01 finding passed
 * it only if WHO-01 was among its rules. The applicable set is not stored; it
 * is re-derived from what the row keeps (catalog version, YMYL, AI suspicion).
 * When the row cannot show that WHO-01 applied, the page did not answer it,
 * rather than passed it.
 */
export async function sitePageResults(
  auditId: string,
): Promise<SitePageResult[]> {
  const [evaluations, who01] = await Promise.all([
    GuidelineEvaluationRepository.getEvaluationsForAudit(auditId),
    GuidelineEvaluationRepository.getResultsForRules(auditId, [AUTHOR_RULE]),
  ]);
  const statusByEvaluation = new Map(
    who01.map((result) => [result.evaluationId, result.status]),
  );
  return evaluations.flatMap((evaluation) => {
    if (
      !evaluation.pageType ||
      evaluation.pageType === "site" ||
      evaluation.errorMessage
    ) {
      return [];
    }
    const asked =
      evaluation.catalogVersion === CATALOG_VERSION &&
      rulesForContext(
        { ymyl: evaluation.ymyl, aiSuspected: evaluation.aiSuspected },
        "page",
      ).some((rule) => rule.id === AUTHOR_RULE);
    const status = statusByEvaluation.get(evaluation.id);
    return [
      {
        pageType: evaluation.pageType,
        who01Status: status ?? (asked ? "pass" : null),
      },
    ];
  });
}

/**
 * The stored site row, in the shape `siteContextFor` reads, or null when the
 * audit has none.
 *
 * Which rules apply comes from the evaluator (run without a judge, which
 * costs nothing); the answers come from the stored findings. Only the pattern
 * rules are read back, since those are all a page takes from the site.
 */
export async function storedSiteEvaluation(
  auditId: string,
  facts: SiteFacts,
  engines: readonly Engine[],
): Promise<PageEvaluation | null> {
  const row = await GuidelineEvaluationRepository.getSiteEvaluation(auditId);
  if (!row || row.errorMessage) return null;
  const [results, { evaluateSite }] = await Promise.all([
    GuidelineEvaluationRepository.getResultsForRules(auditId, [
      ...SITE_PATTERN_RULES,
    ]),
    import("@/server/lib/guidelines/site-evaluator"),
  ]);
  const applicable = await evaluateSite({ facts, engines });
  return {
    ...applicable,
    judge: row.judge ?? "deterministic",
    findings: results
      .filter((result) => result.evaluationId === row.id)
      .map((result) => ({
        ruleId: result.ruleId,
        status: result.status,
        severity: result.severity,
        score: result.score,
        confidence: result.confidence,
        evidence: result.evidence,
        reason: result.reason,
        remediation: result.remediation ?? "",
      })),
  };
}

/**
 * What a page's deterministic rules read beyond the page: the site facts
 * (Bing's repeated-title check) and Bing Webmaster Tools data, when the
 * project is connected. The audit workflow passes the same.
 */
export function pageContext(
  facts: SiteFacts,
  bwt: BwtPageSnapshot | undefined,
): Omit<EvaluationContext, "page"> {
  return { site: { facts }, ...(bwt ? { bwt } : {}) };
}

/**
 * What to tell an agent about an audit the site refused before the crawler
 * read a page: what refused it and the one thing that gets through. On
 * Shopify that is rendering, so the reply carries the exact call to make.
 */
export async function describeRefusedAudit(
  audit: Awaited<ReturnType<typeof resolveAudit>>,
) {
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
  const rerunArgs = [
    `projectId "${audit.projectId}"`,
    `url "${audit.startUrl}"`,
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
