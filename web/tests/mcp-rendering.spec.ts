import { expect, test } from "@playwright/test";

test("the MCP page hydrates even when split route components fail to load", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/[?&]tsr-split=component\b/, (route) => route.abort());
  await page.goto("/features/mcp");
  await page.waitForFunction(() => !("$_TSR" in window));

  // Exercise the page so the prerendered HTML alone can't pass the test.
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("button", { name: "Close menu" })).toBeVisible();
  await expect(page).toHaveTitle(/SEO MCP Server/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "SEO MCP",
  );
});
