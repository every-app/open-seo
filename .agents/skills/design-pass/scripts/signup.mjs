#!/usr/bin/env node
// Create a throwaway email account on a local hosted-mode server and save the
// signed-in browser state for shoot.mjs --storage.
//   node .agents/skills/design-pass/scripts/signup.mjs --base http://localhost:3152 --out ~/.cache/openseo-design/hosted-state.json [--finish]
import { chromium } from "@playwright/test";
import { randomBytes } from "node:crypto";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > -1 ? process.argv[i + 1] : d;
};
const base = arg("base", "http://localhost:3152");
const out = arg("out", "hosted-state.json");
const email = `design-${Date.now()}@example.com`;
// Only a dev server on this machine. The account is a throwaway: its password
// is random, used once here, and never printed or kept.
const origin = new URL(base).origin;
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname)) {
  console.error(`signup.mjs only runs against a local server, not ${origin}`);
  process.exit(1);
}
const password = `Dp-${randomBytes(18).toString("base64url")}-9`;

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 860 },
  });
  const page = await ctx.newPage();
  await page.goto(base + "/sign-up", { waitUntil: "networkidle" });
  if (new URL(page.url()).origin !== origin)
    throw new Error(`Sign-up left ${origin} for ${page.url()}`);
  await page.getByRole("button", { name: /continue with email/i }).click();
  await page.getByLabel(/^email/i).fill(email);
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill(password);
  await pw.nth(1).fill(password);
  await page
    .getByRole("button", { name: /create account|sign up/i })
    .last()
    .click();
  await page.waitForURL(/onboarding|verify|\/p\//, { timeout: 30000 });
  console.log("signed up", email, "->", page.url());
  // --finish: skip through onboarding without a website (no audit, no paid
  // calls), so the app's own pages, billing and settings can be shot.
  if (process.argv.includes("--finish")) {
    const click = async (name) => {
      await page.getByRole("button", { name }).first().click();
      await page.waitForTimeout(1200);
    };
    await click(/skip for now/i); // website
    await click(/skip for now/i); // Search Console
    await click(/^continue/i); // preferences
    await page.getByRole("button", { name: /go to dashboard/i }).click();
    await page.waitForURL(/\/p\//, { timeout: 30000 });
    console.log("onboarded ->", page.url());
  }
  await ctx.storageState({ path: out });
} finally {
  await browser.close();
}
