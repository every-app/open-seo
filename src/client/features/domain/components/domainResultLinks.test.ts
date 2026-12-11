import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { describe, expect, it, vi } from "vitest";
import { Currency } from "@/shared/currency";
import { DomainPagesTable } from "./DomainPagesTable";
import { DomainKeywordsTable } from "./DomainKeywordsTable";

const tableProps = {
  domain: "zumvu.com",
  sortMode: "traffic" as const,
  sortOrder: "desc" as const,
  onSort: vi.fn(),
};
// The links inside the table body (the header has none).
const BODY_LINK = '[role="rowgroup"] a';

describe("domain result links", () => {
  it.each([
    "https://blog.zumvu.com/pounds-to-ounces/",
    "http://blog.zumvu.com/pounds-to-ounces/?unit=oz#calculator",
    "https://zumvu.com/pounds-to-ounces/",
  ])("links Top Pages to the original URL: %s", (page) => {
    const $ = load(
      renderToStaticMarkup(
        createElement(DomainPagesTable, {
          ...tableProps,
          rows: [
            {
              page,
              relativePath: "/pounds-to-ounces/",
              organicTraffic: 100,
              keywords: 10,
            },
          ],
        }),
      ),
    );

    expect($(BODY_LINK).attr("href")).toBe(page);
    expect($(BODY_LINK).text()).toBe("/pounds-to-ounces/");
  });

  it.each([
    [
      "https://blog.zumvu.com/pounds-to-ounces/",
      "https://blog.zumvu.com/pounds-to-ounces/",
    ],
    [null, "https://zumvu.com/pounds-to-ounces/"],
    ["", "https://zumvu.com/pounds-to-ounces/"],
  ])("links Top Keywords with URL %s", (url, expectedHref) => {
    const $ = load(
      renderToStaticMarkup(
        createElement(DomainKeywordsTable, {
          ...tableProps,
          money: { currency: Currency.Usd, perUsd: 1 },
          rows: [
            {
              keyword: "pounds to ounces",
              position: 1,
              searchVolume: 100,
              traffic: 10,
              cpc: null,
              url,
              relativeUrl: "/pounds-to-ounces/",
              keywordDifficulty: null,
            },
          ],
        }),
      ),
    );

    expect($(BODY_LINK).attr("href")).toBe(expectedHref);
    expect($(BODY_LINK).text()).toBe("/pounds-to-ounces/");
  });
});
