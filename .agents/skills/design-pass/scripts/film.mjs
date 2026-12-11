#!/usr/bin/env node
// Film a page loading: a frame every --every ms for --for ms, so what moves
// when data lands can be seen (check.mjs reports that it moved; this shows how).
//
//   node .agents/skills/design-pass/scripts/film.mjs --url http://localhost:3151/p/<id> --out ~/.cache/openseo-design/film \
//     [--width 1280] [--every 200] [--for 3000] [--storage state.json] [--theme dark]
//
// Then: node .agents/skills/design-pass/scripts/sheet.mjs --dir <out> --cols 4 --width 480 --out <out>/sheet.png
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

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
// Whole numbers in a sane range, so a typo can't loop forever (--every 0)
// or fill the disk with frames.
const num = (name, fallback, min, max) => {
  const value = Number(args[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) {
    console.error(`--${name} must be a whole number from ${min} to ${max}`);
    process.exit(1);
  }
  return value;
};
const width = num("width", 1280, 320, 3840);
const every = num("every", 200, 50, 10000);
const total = num("for", 3000, 0, 60000);
const out = path.resolve(args.out ?? "film");
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out))
  if (/^frame-\d+\.png$/.test(f)) fs.rmSync(path.join(out, f));

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({
    colorScheme: args.theme ?? "dark",
    viewport: { width, height: width < 600 ? 844 : 860 },
    isMobile: width < 600,
    hasTouch: width < 600,
    storageState:
      args.storage && fs.existsSync(args.storage) ? args.storage : undefined,
    reducedMotion: "reduce",
  });
  const page = await ctx.newPage();
  const started = Date.now();
  const loading = page.goto(args.url, { waitUntil: "commit" });
  await loading;
  for (let t = 0; t <= total; t += every) {
    const wait = started + t - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    const ms = String(Date.now() - started).padStart(5, "0");
    await page.screenshot({ path: path.join(out, `frame-${ms}.png`) });
  }
} finally {
  await browser.close();
}
console.log(`${fs.readdirSync(out).length} frames in ${out}`);
