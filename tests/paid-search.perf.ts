import { expect, test, type Page } from "@playwright/test";
import { openProject } from "./performance-project";

async function stubEmptyBalance(page: Page) {
  await page.route("**/_serverFn/getBillingAccount_*", (route) =>
    route.fulfill({
      json: { result: { planStatus: "paid", monthlyRemainingUsd: 0 } },
    }),
  );
}

test("a late failure keeps useful rows and retries only when asked", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 720 });
  const project = await openProject(page);
  await stubEmptyBalance(page);
  let searches = 0;
  page.on("request", (request) => {
    const body = request.postData();
    if (body?.includes('"progressive"') && body.includes("partial failure"))
      searches++;
  });
  await page.goto(project + "/keywords?q=partial%20failure&loc=2840");
  const partial = page.getByText("Partial results", { exact: true });
  const retry = page
    .getByRole("alert")
    .getByRole("button", { name: "Try again" });
  await expect(partial).toBeVisible();
  await expect(
    page.getByRole("alert").getByRole("link", { name: "Buy credits" }),
  ).toBeVisible();
  await expect(retry).toBeEnabled();
  await expect(
    page.getByRole("table", { name: "First keyword matches" }),
  ).toContainText("partial failure tools");
  await expect(page.locator(".o-serp-list li").first()).toContainText(
    "example.org",
  );
  expect(searches).toBe(1);
  expect(
    await page.evaluate(
      async () =>
        (await (await caches.open("openseo-keyword-results")).keys()).length,
    ),
  ).toBe(0);

  // The screen stays mounted when switching tabs. Returning to this
  // failed request must not automatically buy the successful leg again.
  const field = page.getByRole("textbox", { name: "Keywords", exact: true });
  await field.fill("second search with a long name");
  await field.press("Enter");
  await expect(
    page.getByRole("table", { name: "Keyword ideas" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Close second search with a long name tab",
    }),
  ).toBeInViewport({ ratio: 0.95 });
  // Once the strip has scrolled, restoring its previous position would
  // hide the new active tab even though its results are on screen.
  await field.fill("coffee grinder");
  await field.press("Enter");
  await expect(
    page.getByRole("table", { name: "Keyword ideas" }),
  ).toContainText("coffee grinder");
  await expect(
    page.getByRole("button", { name: "Close coffee grinder tab" }),
  ).toBeInViewport({ ratio: 0.95 });
  await page.getByRole("tab", { name: /^partial failure/i }).click();
  await expect(partial).toBeVisible();
  expect(searches).toBe(1);
  await retry.click();
  await expect.poll(() => searches).toBe(2);
  await expect(partial).toBeVisible();
  expect(searches).toBe(2);
});

test("starting another search after a deep crawl only buys the new first page", async ({
  page,
}) => {
  const project = await openProject(page);
  const calls: string[] = [];
  page.on("request", (request) => {
    const body = request.postData();
    if (body?.includes('"depth"')) calls.push(body);
  });
  await page.goto(project + "/keywords?q=oranges&loc=2840");
  await expect(
    page.getByRole("table", { name: "Keyword ideas" }),
  ).toBeVisible();
  const more = page.getByRole("button", { name: "Load top 100" });
  await more.click();
  await expect(page.locator(".o-serp-list li").first()).toContainText(
    "Result 11",
  );
  const field = page.getByRole("textbox", { name: "Keywords", exact: true });
  await field.fill("apples");
  await field.press("Enter");
  await expect(page.locator(".o-serp-list li").first()).toContainText("apples");
  await expect(
    page.getByRole("table", { name: "Keyword ideas" }),
  ).toContainText("apples");
  await expect(more).toBeVisible();
  expect(calls).toHaveLength(3);
  expect(calls[2]).toContain("apples");
});

test("a failed deep crawl restores the first page for free and only retries on request", async ({
  page,
}) => {
  const project = await openProject(page);
  let calls = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (route.request().postData()?.includes('"depth"')) {
      calls++;
      if (calls === 2) return route.abort("failed");
    }
    await route.continue();
  });
  await page.goto(project + "/keywords?q=apricots&loc=2840");
  const more = page.getByRole("button", { name: "Load top 100" });
  const first = page.locator(".o-serp-list li").first();
  await more.click();
  await page.getByRole("button", { name: "Show top results" }).click();
  await expect(first).toContainText("Result 1 for apricots");
  expect(calls).toBe(2);
  await more.click();
  await expect(first).toContainText("Result 11 for apricots");
  expect(calls).toBe(3);
});

test("retrying partial research cannot buy a failed deep crawl again", async ({
  page,
}) => {
  const project = await openProject(page);
  let rankingCalls = 0;
  await page.route("**/_serverFn/**", async (route) => {
    const body = route.request().postData();
    if (body?.includes('"depth"')) {
      rankingCalls++;
      if (rankingCalls > 1) return route.abort("failed");
    }
    await route.continue();
  });
  await stubEmptyBalance(page);
  await page.goto(project + "/keywords?q=partial%20failure&loc=2840");
  const partial = page.getByText("Partial results", { exact: true });
  await expect(partial).toBeVisible();
  await page.getByRole("button", { name: "Load top 100" }).click();
  await expect(
    page.getByRole("button", { name: "Show top results" }),
  ).toBeVisible();
  await page
    .getByRole("alert")
    .getByRole("button", { name: "Try again" })
    .click();
  await expect(partial).toBeHidden();
  await expect(partial).toBeVisible();
  expect(rankingCalls).toBe(2);
  await expect(page.locator(".o-serp-list li").first()).toContainText(
    "Result 1",
  );
});

test("rankings follow the authorized market and ignore changes to list size alone", async ({
  page,
}) => {
  const project = await openProject(page);
  const calls: string[] = [];
  let switchMarket = false;
  await page.route("**/_serverFn/**", async (route) => {
    const body = route.request().postData();
    if (body?.includes('"depth"')) calls.push(body);
    // Simulate the server resolving a different project market without
    // invalidating the open page's cache or changing its URL location.
    if (switchMarket && body?.includes('"progressive"'))
      return route.continue({ postData: body.replace("2840", "2276") });
    await route.continue();
  });
  await page.goto(project + "/keywords?q=oranges&loc=2840");
  const ranks = page.locator(".o-serp-list li").first();
  await expect(ranks).toContainText("example.org");
  await expect(page.locator("#kw-title")).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toContain('"en"');
  for (const size of ["300", "500"]) {
    if (size === "500") switchMarket = true;
    await page.getByRole("button", { name: /^Search options/ }).click();
    await page.locator(".o-pop").getByText(size, { exact: true }).click();
    await page.keyboard.press("Escape");
    await page
      .getByRole("textbox", { name: "Keywords", exact: true })
      .press("Enter");
    await expect(page).toHaveURL(new RegExp("kLimit=" + size));
    await expect(page.locator("#kw-title")).toBeVisible();
    await expect(ranks).toContainText("example.org");
    expect(calls).toHaveLength(size === "300" ? 1 : 2);
  }
  expect(calls[1]).toContain('"de"');
});
