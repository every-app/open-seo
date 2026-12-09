import {
  CRAWL_STOP_ISSUE_TYPES,
  type IssueSeverity,
} from "@/shared/audit-issues";
import {
  describeIssue,
  type IssueGroup,
} from "@/client/features/audit/results/issueData";
import type { AuditIssueRow } from "@/client/features/audit/results/types";

/*
 * Prompts that hand audit issues to an AI coding agent. Plain text that needs
 * no knowledge of OpenSEO: the site, the issue, what it means, how to fix it,
 * where it is, and what to do.
 */

/** Pages listed per issue type in the whole-audit prompt. */
export const AUDIT_PROMPT_PAGES = 25;
/** Pages listed in a one-issue prompt; more would bury the instructions. */
export const ISSUE_PROMPT_PAGES = 1_000;

type PromptAudit = {
  projectId: string;
  auditId: string;
  /** The site, as the host most crawled pages were on. */
  canonicalHost: string;
  pageCount: number;
};
type PromptRow = Pick<AuditIssueRow, "pageUrl" | "issueType" | "detailsJson">;
type PromptIssue = { group: IssueGroup; rows: PromptRow[] };

const SEVERITY_NAME: Record<IssueSeverity, string> = {
  critical: "Critical",
  warning: "Warning",
  info: "Notice",
};

const CRAWL_STOPS: readonly string[] = CRAWL_STOP_ISSUE_TYPES;

/** The crawl stopped early: context for the report, nothing to fix on the site. */
export const isCrawlStop = (issueType: string) =>
  CRAWL_STOPS.includes(issueType);

const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function pageLines(rows: PromptRow[], total: number, audit: PromptAudit) {
  const lines = rows.flatMap((row) => {
    const detail = describeIssue(
      row.issueType,
      row.detailsJson,
      audit.canonicalHost,
    );
    return detail
      ? [`- ${row.pageUrl}`, `  ${detail.replaceAll(" ", " ")}`]
      : [`- ${row.pageUrl}`];
  });
  const more = total - rows.length;
  if (more > 0) lines.push(`- and ${count(more, "more page")}`);
  return lines;
}

const fullList = (audit: PromptAudit) =>
  `If you have the OpenSEO MCP connected, get_audit_issues with projectId "${audit.projectId}" and auditId "${audit.auditId}" returns every affected page (it calls notices "info").`;

/** One issue type, for an agent to fix at its source. */
export function issuePrompt(
  audit: PromptAudit,
  group: IssueGroup,
  rows: PromptRow[],
) {
  const shown = rows.slice(0, ISSUE_PROMPT_PAGES);
  return [
    `Fix an SEO issue that a site audit found on ${audit.canonicalHost}.`,
    "",
    `Issue: ${group.title}`,
    `Severity: ${SEVERITY_NAME[group.severity].toLowerCase()} (the audit rates issues critical, warning or notice)`,
    `Affected: ${group.count.toLocaleString("en-US")} of the ${count(audit.pageCount, "page")} crawled`,
    "",
    "What it means:",
    group.explanation,
    "",
    "How to fix:",
    group.howToFix,
    "",
    "Affected pages:",
    ...pageLines(shown, group.count, audit),
    ...(group.count > shown.length ? [fullList(audit)] : []),
    "",
    "What to do:",
    "1. Find where these pages' content or templates live: in this codebase, or in the CMS if the site uses one.",
    "2. Fix the cause at the source. If the pages share a template, layout or pattern, change it once instead of editing each page.",
    "3. Afterwards, check each page's rendered HTML (run the site locally if you can) and confirm the issue is gone.",
    "4. Tell me what you changed, and anything you couldn't fix from here.",
  ].join("\n");
}

/** Every issue type in the audit; the agent asks which severities to fix first. */
export function auditPrompt(
  audit: PromptAudit,
  issues: PromptIssue[],
  stoppedEarly: boolean,
) {
  const toFix = issues.filter((issue) => !isCrawlStop(issue.group.issueType));
  const severityLine = (severity: IssueSeverity, label: string) => {
    const types = toFix.filter((issue) => issue.group.severity === severity);
    const total = types.reduce((sum, issue) => sum + issue.group.count, 0);
    return `- ${label}: ${
      types.length === 0
        ? "none"
        : `${count(total, "issue")} of ${count(types.length, "type")}`
    }`;
  };
  // The crawl's own limits, as one sentence each: "page limit: 10 pages
  // crawled, 118 found but not crawled".
  const crawlNotes = issues
    .filter((issue) => isCrawlStop(issue.group.issueType))
    .map((issue) => {
      const reason = issue.group.title.replace(/^Crawl stopped early: /, "");
      const row = issue.rows[0];
      const detail = row
        ? describeIssue(row.issueType, row.detailsJson, audit.canonicalHost)
        : null;
      return `The crawl stopped early (${reason}${detail ? `: ${detail}` : ""}), so this covers part of the site.`;
    });

  return [
    `Help me fix the SEO issues a site audit found on ${audit.canonicalHost}.`,
    "",
    "Before you change anything, ask me which severity levels to work on:",
    "- Critical issues are almost always worth fixing.",
    "- Warnings usually are.",
    "- Notices are lower severity and not always worth fixing. Whether each one matters depends on the site, so check each against this website before spending effort on it.",
    "Recommend a starting set based on the counts below, then wait for my answer.",
    "",
    `What the audit found on the ${count(audit.pageCount, "page")} it crawled:`,
    severityLine("critical", "Critical"),
    severityLine("warning", "Warnings"),
    severityLine("info", "Notices"),
    ...crawlNotes,
    ...(stoppedEarly
      ? [
          "The audit stopped before it finished, so this covers the pages it reached.",
        ]
      : []),
    "",
    "Then, for each issue type I pick:",
    "1. Find where the affected pages' content or templates live: in this codebase, or in the CMS if the site uses one.",
    "2. Fix the cause at the source. A change to a shared template or layout beats editing pages one by one.",
    "3. Afterwards, check the affected pages' rendered HTML (run the site locally if you can) and confirm the issue is gone.",
    "When you're done, tell me what you changed, and anything you skipped or couldn't fix.",
    "",
    `Each list below shows up to ${AUDIT_PROMPT_PAGES} pages. ${fullList(audit)}`,
    ...toFix.flatMap(({ group, rows }) => [
      "",
      `## ${SEVERITY_NAME[group.severity]}: ${group.title} (${count(group.count, "page")})`,
      `What it means: ${group.explanation}`,
      `How to fix: ${group.howToFix}`,
      "Pages:",
      ...pageLines(rows.slice(0, AUDIT_PROMPT_PAGES), group.count, audit),
    ]),
  ].join("\n");
}
