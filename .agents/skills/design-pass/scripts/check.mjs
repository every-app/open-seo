#!/usr/bin/env node
// Check pages against the design language's measurable rules, so a new screen
// can be checked without a full design pass.
//
//   node .agents/skills/design-pass/scripts/check.mjs --set .agents/skills/design-pass/scripts/sets/survey.mjs \
//     [--base http://localhost:3151] [--project id] [--only name,name]
//     [--widths 390,1280] [--storage state.json] [--focus] [--theme dark]
//
// Takes the same shot sets as shoot.mjs. For each page and width it reports:
//   scroll   the page scrolls sideways                         (fail)
//   overflow something sticks out of its panel                (fail)
//   primary  more than one visible primary button in the view (fail)
//   edge     panel text off the shared edge (pad, or pad + 32) (fail)
//   shift    layout shift while data loads, CLS over 0.01     (warn; fail over 0.05)
//   focus    with --focus: a Tab stop with no visible ring    (fail)
// Exits 1 when anything fails.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  findOverflow,
  focusState,
  offEdge,
  recordShifts,
  visiblePrimaries,
} from "./lib/measure.mjs";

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
const base = args.base ?? "http://localhost:3151";
const widths = (args.widths ?? "390,1280").split(",").map(Number);
const only = args.only ? new Set(args.only.split(",")) : null;
const storage =
  args.storage && fs.existsSync(args.storage) ? args.storage : undefined;
const set = (await import(pathToFileURL(path.resolve(args.set)).href)).default;
// Every page stays on --base: a shot path must start with "/" and resolve to
// the same origin, and the page must still be there after redirects and the
// shot's own steps, so a set can't point the browser (and --storage's
// session) at another site.
const origin = new URL(base).origin;
function pageUrl(shotPath, project) {
  const url =
    typeof shotPath === "string" && shotPath.startsWith("/")
      ? new URL(base + shotPath.replaceAll("{project}", project))
      : null;
  if (url?.origin !== origin)
    throw new Error(`Shot path leaves ${origin}: ${JSON.stringify(shotPath)}`);
  return url.href;
}
const onBase = (page) => new URL(page.url()).origin === origin;
function assertOnBase(page) {
  if (!onBase(page)) throw new Error(`Left ${origin} for ${page.url()}`);
}
try {
  for (const shot of set) pageUrl(shot.path, "project");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const SKELETONS =
  ".o-skeleton, .o-skel, .o-ghost, .animate-pulse, [data-slot=skeleton], [aria-busy=true]";

let failed = 0;
let warned = 0;
const browser = await chromium.launch();
try {
  const context = (phone) =>
    browser.newContext({
      colorScheme: args.theme ?? "dark",
      viewport: phone
        ? { width: 390, height: 844 }
        : { width: 1280, height: 860 },
      isMobile: phone,
      hasTouch: phone,
      storageState: storage,
      reducedMotion: "reduce",
    });
  const desk = await context(false);
  const phone = await context(true);
  await desk.addInitScript(recordShifts);
  await phone.addInitScript(recordShifts);

  let project = args.project;
  if (!project) {
    const page = await desk.newPage();
    await page.goto(base + "/", { waitUntil: "networkidle" });
    await page.waitForURL(/\/p\/[^/]+/, { timeout: 20000 }).catch(() => {});
    project = page.url().match(/\/p\/([^/?#]+)/)?.[1];
    await page.close();
  }
  // No project means the session isn't signed in to one: every /p/ page
  // would measure a redirect or not-found screen and pass for nothing.
  if (!project && set.some((shot) => shot.path.includes("{project}")))
    throw new Error(
      "No project: / didn't open one. Pass --storage for a signed-in session, or --project <id>.",
    );

  for (const shot of set) {
    if (only && !only.has(shot.name)) continue;
    for (const width of shot.widths ?? widths) {
      const page = await (width < 600 ? phone : desk).newPage();
      await page.setViewportSize({ width, height: width < 600 ? 844 : 860 });
      const issues = [];
      try {
        await page.goto(pageUrl(shot.path, project), {
          waitUntil: "networkidle",
          timeout: 45000,
        });
        assertOnBase(page);
        if (typeof shot.wait === "string")
          await page.waitForSelector(shot.wait, { timeout: 15000 });
        else await page.waitForTimeout(shot.wait ?? 600);
        await page
          .waitForFunction((s) => !document.querySelector(s), SKELETONS, {
            timeout: 12000,
          })
          .catch(() =>
            issues.push(["warn", "load", "skeletons still showing after 12s"]),
          );
        await page.waitForTimeout(400);

        const shifts = await page.evaluate(() => window.__shifts ?? []);
        const cls = shifts.reduce((sum, s) => sum + s.value, 0);
        if (cls > 0.01) {
          const top = shifts
            .sort((a, b) => b.value - a.value)
            .slice(0, 2)
            .map(
              (s) =>
                `${s.value.toFixed(3)} at ${s.t}ms: ${s.sources.slice(0, 2).join(", ")}`,
            )
            .join("; ");
          issues.push([
            cls > 0.05 ? "fail" : "warn",
            "shift",
            `CLS ${cls.toFixed(3)} (${top})`,
          ]);
        }

        if (shot.run) await shot.run(page, { width, project });
        assertOnBase(page);
        await page.waitForTimeout(250);

        for (const o of await page.evaluate(findOverflow))
          issues.push([
            "fail",
            o.in === "page scroll" ? "scroll" : "overflow",
            `${o.over}px past ${o.in}: ${o.el}`,
          ]);
        const primaries = await page.evaluate(visiblePrimaries);
        if (primaries.length > 1)
          issues.push([
            "fail",
            "primary",
            `${primaries.length}: ${primaries.join(" | ")}`,
          ]);
        for (const e of await page.evaluate(offEdge))
          issues.push(["fail", "edge", `${e.el} at ${e.x}px, want ${e.want}`]);

        if (args.focus) {
          const seen = new Set();
          for (let i = 0; i < 25; i++) {
            await page.keyboard.press("Tab");
            const f = await page.evaluate(focusState);
            if (!f || seen.has(f.el)) continue;
            seen.add(f.el);
            if (f.onScreen && !f.visible)
              issues.push(["fail", "focus", `no visible ring on ${f.el}`]);
          }
        }
      } catch (err) {
        issues.push(["fail", "error", err.message.split("\n")[0]]);
      }
      const label = `${shot.name}@${width}`;
      if (!issues.length) console.log(`ok    ${label}`);
      for (const [level, kind, text] of issues) {
        if (level === "fail") failed++;
        else warned++;
        console.log(`${level.padEnd(5)} ${label} ${kind}: ${text}`);
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`\n${failed} failed, ${warned} warnings`);
process.exit(failed ? 1 : 0);
