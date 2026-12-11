#!/usr/bin/env node
// Shoot one element (or region) at 3x, for checking 1–2px alignment, glyphs
// and focus rings that a full-page shot is too small to show.
//   node .agents/skills/design-pass/scripts/zoom.mjs --url http://localhost:3151/p/x/keywords \
//     --selector ".o-bar" [--pad 8] [--theme dark] [--width 1280] [--storage s.json]
//     [--css "a{b:c}"] [--fill "input|text"] [--focus selector] [--hover selector] --out crop.png
import { chromium } from "@playwright/test";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > -1 ? process.argv[i + 1] : d;
};
// Numbers in a sane range, so a typo can't ask for a giant image.
const num = (name, fallback, min, max) => {
  const value = Number(arg(name, fallback));
  if (!Number.isFinite(value) || value < min || value > max) {
    console.error(`--${name} must be a number from ${min} to ${max}`);
    process.exit(1);
  }
  return value;
};
const scale = num("scale", 3, 1, 4);
const width = num("width", 1280, 320, 3840);
const pad = num("pad", 8, 0, 200);
// The crop's longest side in CSS pixels; a whole long page is cut here.
const MAX_SIDE = 4000;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({
    colorScheme: arg("theme", "dark"),
    deviceScaleFactor: scale,
    viewport: { width, height: 860 },
    isMobile: width < 600,
    hasTouch: width < 600,
    storageState: arg("storage"),
    reducedMotion: "reduce",
  });
  const page = await ctx.newPage();
  await page.goto(arg("url"), { waitUntil: "networkidle" });
  // Wait for the app to render something, then for its skeletons to go.
  await page
    .waitForSelector(arg("wait", ".o-panel, .o-msg, main"), { timeout: 15000 })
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
  await page.waitForTimeout(500);
  // --css injects a rule for a quick A/B without touching the source.
  if (arg("css")) await page.addStyleTag({ content: arg("css") });
  const fill = arg("fill");
  if (fill) {
    const [sel, text] = fill.split("|");
    await page.locator(sel).first().fill(text);
  }
  if (arg("focus")) {
    await page.locator(arg("focus")).first().focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
  }
  if (arg("hover")) await page.locator(arg("hover")).first().hover();
  await page.waitForTimeout(200);
  const el = page.locator(arg("selector", "body")).first();
  const box = await el.boundingBox();
  if (!box)
    throw new Error(`Nothing visible to zoom on: ${arg("selector", "body")}`);
  await page.screenshot({
    path: arg("out", "zoom.png"),
    clip: {
      x: Math.max(0, box.x - pad),
      y: Math.max(0, box.y - pad),
      width: Math.min(box.width + pad * 2, MAX_SIDE),
      height: Math.min(box.height + pad * 2, MAX_SIDE),
    },
  });
  console.log(arg("out", "zoom.png"));
} finally {
  await browser.close();
}
