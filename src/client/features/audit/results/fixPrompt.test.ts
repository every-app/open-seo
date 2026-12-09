import { describe, expect, it, vi } from "vitest";
import { toIssueGroups } from "./issueData";
import { auditPrompt } from "./fixPrompt";

vi.mock("@/serverFunctions/audit", () => ({ getAuditIssues: vi.fn() }));

const audit = {
  projectId: "p1",
  auditId: "a1",
  canonicalHost: "example.com",
  pageCount: 200,
};

function issue(
  issueType: string,
  count: number,
  detailsJson: string | null = null,
) {
  const [group] = toIssueGroups([{ issueType, severity: "info", count }]);
  const rows = Array.from({ length: count }, (_, index) => ({
    pageUrl: `https://example.com/p${index}`,
    issueType,
    detailsJson,
  }));
  return { group, rows };
}

describe("auditPrompt", () => {
  it("lists 25 pages per issue type and says how many more there are", () => {
    const prompt = auditPrompt(audit, [issue("title-too-long", 30)], false);

    expect(prompt).toContain("https://example.com/p24");
    expect(prompt).not.toContain("https://example.com/p25");
    expect(prompt).toContain("- and 5 more pages");
    expect(prompt).toContain('auditId "a1"');
  });

  it("reports a stopped crawl as context, not as an issue to fix", () => {
    const stop = issue(
      "crawl-page-limit",
      1,
      '{"pagesCrawled":200,"urlsNotCrawled":40}',
    );

    const prompt = auditPrompt(audit, [stop], false);

    expect(prompt).toContain(
      "The crawl stopped early (page limit: 200 pages crawled, 40 found but not crawled)",
    );
    expect(prompt).toContain("- Warnings: none");
    expect(prompt).not.toContain("## Warning");
  });
});
