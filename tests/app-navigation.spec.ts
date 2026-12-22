import { expect, test } from "@playwright/test";

test("Back after the OpenSEO link returns to the previous project page", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForURL(/\/p\/[^/]+\/?$/, { timeout: 30_000 });
  const dashboardUrl = page.url();

  await page.goto(`${dashboardUrl.replace(/\/$/, "")}/keywords`);
  const keywordsUrl = page.url();

  await page.getByRole("link", { name: "OpenSEO", exact: true }).click();
  await page.waitForURL(dashboardUrl);

  await page.goBack();
  await expect(page).toHaveURL(keywordsUrl);
});

test("the sidebar remembers the chosen tab for each tool", async ({ page }) => {
  await page.goto("/");
  await page.waitForURL(/\/p\/[^/]+\/?$/);
  const sidebar = page.getByRole("navigation", { name: "Main navigation" });
  for (const [tool, initial, choice] of [
    ["Rank Tracking", "Google Search", "Google Maps"],
    ["Keywords", "Research", "Saved Keywords"],
    ["AI Visibility", "Prompt Tracking", "Prompt Explorer"],
  ]) {
    const item = sidebar.getByRole("link", { name: tool, exact: true });
    const tabs = page.getByRole("navigation", { name: tool, exact: true });
    const selected = tabs.getByRole("link", { name: choice });
    await item.click();
    const first = tabs.getByRole("link", { name: initial, exact: true });
    await expect(first).toHaveAttribute("aria-current", "page");
    const originalUrl = page.url();
    await selected.click();
    await expect(selected).toHaveAttribute("aria-current", "page");
    await expect(item).toHaveAttribute("aria-current", "page");

    // A direct link still opens its own tab without changing the preference.
    await page.goto(originalUrl);
    await expect(first).toHaveAttribute("aria-current", "page");
    await item.click();
    await expect(selected).toHaveAttribute("aria-current", "page");
  }
});
