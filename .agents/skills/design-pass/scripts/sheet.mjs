#!/usr/bin/env node
// Lay screenshots out on one labelled sheet, so a whole round can be looked at
// in one image.
//
//   Contact sheet:  node .agents/skills/design-pass/scripts/sheet.mjs --dir r1 --match 1280-dark --out r1/sheet.png
//   Before/after:   node .agents/skills/design-pass/scripts/sheet.mjs --before r0 --after r1 --match 1280-dark --out cmp.png
//
// --cols N (default 2 for contact sheets), --width px of each cell (default 900).
import { chromium } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] ?? "1"]);
    return acc;
  }, []),
);
const match = args.match ? new RegExp(args.match) : /./;
const cell = Number(args.width ?? 900);
const list = (dir) =>
  fs
    .readdirSync(dir)
    .filter(
      (f) => f.endsWith(".png") && match.test(f) && !f.startsWith("sheet"),
    )
    .sort();
// File names go into the page as text, never as markup.
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const img = (p) =>
  `data:image/png;base64,${fs.readFileSync(p).toString("base64")}`;

if (Boolean(args.before) !== Boolean(args.after)) {
  console.error("Before/after needs both --before and --after.");
  process.exit(1);
}
let body;
if (args.before) {
  const names = list(args.after);
  body = names
    .map((n) => {
      const b = path.join(args.before, n);
      const a = path.join(args.after, n);
      return `<div class="row"><div class="lab">${esc(n)}</div><div class="pair">
        <figure><figcaption>before</figcaption>${fs.existsSync(b) ? `<img src="${img(b)}">` : "<div class=none>—</div>"}</figure>
        <figure><figcaption>after</figcaption><img src="${img(a)}"></figure></div></div>`;
    })
    .join("");
} else {
  const cols = Number(args.cols ?? 2);
  body = `<div class="grid" style="grid-template-columns:repeat(${cols}, ${cell}px)">${list(
    args.dir,
  )
    .map(
      (n) =>
        `<figure><figcaption>${esc(n)}</figcaption><img src="${img(path.join(args.dir, n))}"></figure>`,
    )
    .join("")}</div>`;
}
const html = `<!doctype html><style>
body{margin:0;padding:16px;background:#777;font:600 14px/1.3 system-ui;color:#fff}
.grid{display:grid;gap:16px}.row{margin-bottom:24px}.lab{margin:0 0 6px}
.pair{display:grid;grid-template-columns:repeat(2, ${cell}px);gap:16px}
figure{margin:0}figcaption{margin:0 0 4px;font-weight:500;opacity:.9}
img{display:block;width:100%;outline:1px solid #0006}.none{height:200px;background:#555}
</style>${body}`;
// The page goes in a private temp folder (the inlined shots can show account
// data) and is removed whatever happens. It needs no script, so none runs.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "design-sheet-"));
const tmp = path.join(tmpDir, "sheet.html");
let browser;
try {
  fs.writeFileSync(tmp, html, { mode: 0o600 });
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 400, height: 400 },
    javaScriptEnabled: false,
  });
  await page.goto(pathToFileURL(tmp).href);
  await page.screenshot({ path: args.out, fullPage: true });
} finally {
  await browser?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
console.log(args.out);
