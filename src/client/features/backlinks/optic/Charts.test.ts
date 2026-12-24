import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { expect, it, vi } from "vitest";
import { NewLostChart } from "./Charts";

vi.mock("cloudflare:workers", () => ({ env: {} }));

it.each([
  [174, 3],
  [3, 174],
])("keeps %i won and %i lost inside the plot", (won, lost) => {
  const chart = createElement(NewLostChart, {
    grain: "domains",
    linkUnit: "pages",
    rows: [
      {
        date: "2026-12-01",
        newReferringDomains: won,
        lostReferringDomains: lost,
        newBacklinks: null,
        lostBacklinks: null,
      },
    ],
  });
  const $ = load(renderToStaticMarkup(chart));
  const heights = $("[data-bar]")
    .map((_, bar) => Number.parseFloat($(bar).css("height") ?? ""))
    .get();
  expect(Math.max(...heights)).toBeCloseTo(100);
});
