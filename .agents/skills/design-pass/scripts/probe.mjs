#!/usr/bin/env node
// Measure a page instead of guessing from a screenshot.
//
//   node .agents/skills/design-pass/scripts/probe.mjs --url http://localhost:3151/p/<id>/saved --width 390 \
//     [--theme dark] [--storage state.json] [--eval "js returning JSON"] [--overflow]
//
// --overflow lists every element wider than its panel or the viewport (the
// usual phone bug), with its selector path and how far it sticks out.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import { findOverflow } from "./lib/measure.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--"))
      acc.push([
        a.slice(2),
        all[i + 1]?.startsWith("--") ? "1" : (all[i + 1] ?? "1"),
      ]);
    return acc;
  }, []),
);
const width = Number(args.width ?? 1280);
const storage =
  args.storage && fs.existsSync(args.storage) ? args.storage : undefined;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({
    colorScheme: args.theme ?? "dark",
    viewport: { width, height: width < 600 ? 844 : 860 },
    isMobile: width < 600,
    hasTouch: width < 600,
    storageState: storage,
    reducedMotion: "reduce",
  });
  const page = await ctx.newPage();
  await page.goto(args.url, { waitUntil: "networkidle" });
  // Wait for the app to render something, then for its skeletons to go.
  await page
    .waitForSelector(args.wait ?? ".o-panel, .o-msg, main", { timeout: 15000 })
    .catch(() => {});
  await page
    .waitForFunction(
      () =>
        !document.querySelector(
          ".o-skeleton, .o-skel, .o-ghost, .animate-pulse, [data-slot=skeleton], [aria-busy=true]",
        ),
      null,
      { timeout: 12000 },
    )
    .catch(() => {});
  await page.waitForTimeout(400);

  if (args.overflow) {
    const found = await page.evaluate(findOverflow);
    console.log(
      found.length
        ? found.map((f) => `${f.over}px past ${f.in}: ${f.el}`).join("\n")
        : "ok: nothing overflows",
    );
  }
  if (args.eval)
    console.log(JSON.stringify(await page.evaluate(args.eval), null, 2));
} finally {
  await browser.close();
}
