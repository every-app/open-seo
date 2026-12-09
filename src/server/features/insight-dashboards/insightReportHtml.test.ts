import { describe, expect, it } from "vitest";
import { insightReportHtml } from "./insightReportHtml";

describe("insightReportHtml", () => {
  it("preserva a fonte e o período sem interpretar texto do painel como HTML", () => {
    const html = insightReportHtml({
      title: '<img src=x onerror="alert(1)">',
      generatedAt: "2026-12-04T16:00:00Z",
      metrics: [
        {
          id: "gsc.clicks",
          value: 120,
          previous: 100,
          status: "ok",
          startDate: "2026-11-06",
          endDate: "2026-12-03",
          fetchedAt: "2026-12-04T16:00:00Z",
        },
      ],
    });
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain("<img");
    expect(html).toContain("Google Search Console");
    expect(html).toContain("2026-11-06 a 2026-12-03");
  });
});
