import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { expect, it, vi } from "vitest";
import { mapBacklinksRows } from "@/server/features/backlinks/services/backlinksRowMappers";
import { LinksTable } from "./LinksTable";

// The Optic kit reaches server modules through the search tabs.
vi.mock("cloudflare:workers", () => ({ env: {} }));

it("distinguishes zero from missing spam scores and marks likely spam from the threshold up", () => {
  const rows = mapBacklinksRows(
    [undefined, null, 0, 39, 40].map((score) => ({
      url_from: "https://openseo.so/",
      backlink_spam_score: score,
    })),
  );
  const html = renderToStaticMarkup(
    createElement(LinksTable, {
      rows,
      targetHost: "openseo.so",
      sort: { field: "firstSeen", dir: "desc" },
      onSort: vi.fn(),
      expansion: null,
      onLookUp: vi.fn(),
    }),
  );
  const $ = load(html);
  const spamColumn = $('[role="columnheader"]')
    .toArray()
    .findIndex((header) => $(header).text() === "Spam");
  const scores = $('.o-tbody [role="row"]')
    .map((_, row) => $(row).find('[role="cell"]').eq(spamColumn).text())
    .get();
  expect(scores).toEqual(["–", "–", "0", "39", "40"]);
  expect($("[title='Spam score unknown']")).toHaveLength(2);
  expect($("[title='Likely spam']").text()).toBe("40");
});
