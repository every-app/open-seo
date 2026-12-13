import { expect, test, type Page, type Route } from "@playwright/test";
import { expectFirstResult, openProject } from "./performance-project";

// Named only in the isolated performance build. The production loaders,
// query keys and page components run in the browser.
const rpc = (name: string) => `**/_serverFn/${name}_*`;

async function projectPath(page: Page) {
  const path = await openProject(page);
  await page.goto("about:blank");
  return path;
}

async function hold(
  page: Page,
  name: string,
  respond: (route: Route) => Promise<void> = (route) => route.continue(),
) {
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let requested = false;
  await page.route(rpc(name), async (route) => {
    requested = true;
    await pending;
    await respond(route);
  });
  return {
    release() {
      resume();
      expect(requested, `Expected ${name} to be waiting`).toBe(true);
    },
  };
}

const tracker = { id: "sample", scheduleInterval: "manual" };
for (const { path, preference, data, result, text } of [
  {
    path: "rank-tracking",
    preference: "getCurrency",
    data: "getRankTrackingConfigSummaries",
    text: "example.org",
    result: [
      {
        ...tracker,
        domain: "example.org",
        locationCode: 2840,
        devices: "both",
        keywordCount: 0,
      },
    ],
  },
  {
    path: "local-seo",
    preference: "getDistanceUnit",
    data: "listLocalTrackers",
    text: "Example coffee",
    result: [
      { ...tracker, title: "Example coffee", gridSize: 5, spacingKm: 1 },
    ],
  },
  {
    path: "saved",
    preference: "getCurrency",
    data: "getSavedKeywords",
    text: "coffee beans",
    result: {
      rows: [
        { id: "sample", keyword: "coffee beans", locationCode: 2840, tags: [] },
      ],
      totalCount: 1,
      tags: [],
    },
  },
]) {
  test(`${path} reads the list once without waiting for preferences`, async ({
    page,
  }) => {
    const project = await projectPath(page);
    const settings = await hold(page, preference);
    const rows = page.waitForResponse(rpc(data), { timeout: 4000 });
    let requests = 0;
    await page.route(rpc(data), async (route) => {
      requests++;
      await route.fulfill({ json: { result } });
    });
    try {
      await page.goto(project + "/" + path, { waitUntil: "domcontentloaded" });
      expect((await rows).ok()).toBe(true);
    } finally {
      settings.release();
    }
    await expectFirstResult(
      page.getByText(text, { exact: true }).first(),
      path,
    );
    expect(requests).toBe(1);
  });
}

test("dashboard shows its setup actions without waiting for site health", async ({
  page,
}) => {
  const project = await projectPath(page);
  const overview = await hold(page, "getDashboardOverview");
  try {
    await page.goto(project);
    await expectFirstResult(
      page.getByRole("button", { name: "Explore competitor", exact: true }),
      "Dashboard",
    );
    await expect(page.locator(".o-dash-grid #connect-gsc")).toBeVisible();
  } finally {
    overview.release();
  }
});

test("integration settings open without waiting for other providers", async ({
  page,
}) => {
  const project = await projectPath(page);
  const analytics = await hold(page, "getProjectAnalyticsSources");
  try {
    await page.goto(project + "/settings/integrations");
    await expect(
      page.locator("#indexnow").getByRole("link", { name: "General settings" }),
    ).toBeVisible({ timeout: 3000 });
  } finally {
    analytics.release();
  }
});

async function stub(page: Page, name: string, result: unknown) {
  await page.route(rpc(name), (route) => route.fulfill({ json: { result } }));
}

function backlinksOverview(target: string) {
  return {
    target,
    displayTarget: target,
    scope: "subdomains",
    summary: { backlinks: 123, referringDomains: 45 },
    trends: [],
    newLostTrends: [],
    fetchedAt: new Date().toISOString(),
  };
}

for (const path of ["backlinks", "search-performance"]) {
  test(`${path} paints data within budget even when the overview stalls`, async ({
    page,
  }) => {
    const project = await projectPath(page);
    await page.setViewportSize({ width: 390, height: 720 });
    const links = path === "backlinks";
    if (links) {
      await stub(page, "getBacklinksRows", {
        rows: Array.from({ length: 7 }, (_, i) => ({
          urlFrom: `https://source.example/post-${i}`,
          rank: 46,
          relAttributes: [],
        })),
        totalCount: 7,
      });
    } else {
      await stub(page, "getGscConnection", {
        connected: true,
        siteUrl: "https://site.example/",
      });
      await stub(page, "getSearchPerformanceOpportunities", {
        connected: true,
        rows: [],
      });
      await stub(page, "getSearchPerformanceTable", {
        connected: true,
        rows: [{ key: "search example", clicks: 46 }],
      });
    }
    const summary = await hold(
      page,
      links ? "getBacklinksOverview" : "getSearchPerformanceReport",
      (route) =>
        links
          ? route.fulfill({
              json: {
                result: {
                  ...backlinksOverview("example.org"),
                  trends: [
                    {
                      date: "2026-09-01",
                      backlinks: 7,
                      referringDomains: 1,
                      rank: 46,
                    },
                  ],
                  newLostTrends: [
                    { date: "2026-09-01", newBacklinks: 4, lostBacklinks: 1 },
                  ],
                },
              },
            })
          : route.abort(),
    );
    const below = page.locator(links ? ".o-panel.o-results" : ".sp-moved");
    const panelTop = () =>
      below.evaluate((node) => node.getBoundingClientRect().top + scrollY);
    let top = 0;
    try {
      await page.goto(
        project +
          "/" +
          path +
          (links ? "?target=example.org&scope=subdomains" : "?tab=queries"),
        { waitUntil: "domcontentloaded" },
      );
      const row = page
        .locator('[aria-label^="First results by"] [data-row-index="0"]')
        .filter({ hasText: links ? "source.example" : "search example" })
        .filter({ hasText: "46" });
      await expectFirstResult(row, path);
      // A preview used to unmount every lower panel, making the page
      // collapse until the slow overview returned.
      await expect(below.locator(".o-skeleton .o-row").first()).toBeVisible();
      top = await panelTop();
    } finally {
      summary.release();
    }
    if (links) {
      await expect(page.locator("#bl-ov-title")).toBeVisible();
      await expect(below.locator(".o-skeleton")).toHaveCount(0);
      expect(Math.abs((await panelTop()) - top)).toBeLessThanOrEqual(8);
    }
  });
}

test("a failed Backlinks refresh keeps the last overview and offers a retry", async ({
  page,
}) => {
  const project = await projectPath(page);
  await stub(page, "getBacklinksRows", { rows: [], totalCount: 0 });
  let calls = 0;
  await page.route(rpc("getBacklinksOverview"), (route) => {
    calls++;
    if (calls === 3) return route.abort();
    const target = calls === 2 ? "second.org" : "first.org";
    return route.fulfill({ json: { result: backlinksOverview(target) } });
  });
  await page.goto(project + "/backlinks?target=first.org&scope=subdomains");
  const title = page.locator("#bl-ov-title");
  await expect(title).toHaveText("first.org");
  await page.clock.setFixedTime(new Date(Date.now() + 6 * 60_000));
  const input = page.getByRole("textbox", { name: "Domain or URL" });
  await input.fill("second.org");
  await input.press("Enter");
  await expect(title).toHaveText("second.org");
  await page.getByRole("tab", { name: /^first\.org/i }).click();
  await expect.poll(() => calls).toBe(3);
  await expect(title).toHaveText("first.org");
  const alert = page.getByRole("alert");
  await alert
    .getByRole("button", { name: "Try again" })
    .click({ timeout: 3000 });
  await expect(alert).toBeHidden();
  expect(calls).toBe(4);
});

test("a report from the list opens its document once while metadata refreshes", async ({
  page,
}) => {
  const project = await projectPath(page);
  const report = {
    id: "905016d9-2f7c-4f98-b52c-a9ff10771eee",
    title: "Weekly search",
    updatedAt: "2026-10-05T10:00:00Z",
    createdBy: "Agent",
    skill: null,
  };
  await stub(page, "listReports", { reports: [report] });
  const metadata = await hold(page, "getReport", (route) =>
    route.fulfill({ json: { result: { ...report, title: "Updated report" } } }),
  );
  let documents = 0;
  await page.route("**/r/" + report.id, (route) => {
    documents++;
    return route.fulfill({
      contentType: "text/html",
      body: "<h1>Search traffic</h1>",
    });
  });
  await page.goto(project + "/reports");
  // Count the first frame with actual content and no loading overlay.
  const sheet = page.locator(".o-rp-sheet:not(:has(.o-rp-sheet-wait)) iframe");
  try {
    const title = page.getByText(report.title, { exact: true });
    await expect(title).toBeVisible();
    const start = await page.evaluate(() => performance.now());
    await title.click();
    const traffic = sheet.contentFrame().getByText("Search traffic");
    await expectFirstResult(traffic, "Report", start);
    await expect(sheet).toHaveAttribute("sandbox", /allow-scripts/);
    await expect(sheet).not.toHaveAttribute("sandbox", /allow-same-origin/);
  } finally {
    metadata.release();
  }
  await expect(sheet).toHaveAttribute("title", "Updated report");
  expect(documents).toBe(1);
});

for (const status of ["completed", "running"]) {
  test(`audit history starts the summary only for terminal runs (${status})`, async ({
    page,
  }) => {
    const project = await projectPath(page);
    const audit = {
      id: "f4047155-43de-48d0-844f-0762398d58ae",
      startUrl: "https://example.org/",
      startedAt: "2026-10-05T10:00:00Z",
      pagesCrawled: 1,
      pagesTotal: 2,
      status,
    };
    await stub(page, "getAuditHistory", [audit]);
    await stub(page, "getCrawlProgress", []);
    const current = await hold(page, "getAuditStatus", (route) =>
      route.fulfill({
        json: { result: { ...audit, currentPhase: "crawling" } },
      }),
    );
    let summaries = 0;
    await page.route(rpc("getAuditSummary"), (route) => {
      summaries++;
      return route.fulfill({
        json: {
          result: {
            audit: { ...audit, config: { maxPages: 100 } },
            pageCount: 1,
            issueCount: 0,
            issueGroups: [],
            fetchClassCounts: { ok: 1, blocked: 0, rate_limited: 0, error: 0 },
            averageResponseMs: 230,
            canonicalHost: "example.org",
            lighthouse: [],
          },
        },
      });
    });
    await page.goto(project + "/audit");
    const row = page.locator('[aria-label="Audits"] [data-row-index="0"]');
    await expect(row).toBeVisible();
    const start = await page.evaluate(() => performance.now());
    try {
      await row.click();
      await expect(page.getByText("Opening the audit")).toBeVisible();
      if (status === "completed")
        await expect.poll(() => summaries, { timeout: 2000 }).toBe(1);
    } finally {
      current.release();
    }
    if (status === "running") {
      await expect(page.getByText("Crawling pages")).toBeVisible();
      expect(summaries).toBe(0);
    } else {
      await expectFirstResult(
        page.getByText(/on 1 page crawled/),
        "Audit",
        start,
      );
      expect(summaries).toBe(1);
    }
  });
}

test("Prompt Explorer keeps the first answer open while a slower model finishes", async ({
  page,
}) => {
  const project = await projectPath(page);
  await page.setViewportSize({ width: 390, height: 720 });
  // Open an existing tracker. The default no-auth project has no website.
  await stub(page, "getProjects", [
    {
      id: project.split("/").at(-1),
      name: "Coffee",
      domain: "example.org",
      locationCode: 2840,
      languageCode: "en",
    },
  ]);
  await stub(page, "getAiResearchSetup", { status: "ready" });
  const models = encodeURIComponent(JSON.stringify(["chat_gpt", "claude"]));
  // The isolated worker can keep cached answers across test runs.
  await page.goto(
    project +
      "/prompt-explorer?q=coffee" +
      Date.now() +
      "&web=false&models=" +
      models,
    { waitUntil: "domcontentloaded" },
  );
  const reader = page.locator(".pe-answer");
  await expectFirstResult(
    reader.filter({ hasText: "Early answer" }),
    "Prompt Explorer",
  );
  await expect(reader).toHaveText("Early answer");
  const top = await reader.evaluate((node) => node.getBoundingClientRect().top);
  await expect(page.getByText("1 of 2 finished")).toBeVisible();
  await expect(page.locator(".pe-compare .pe-state")).toHaveCount(0);
  await expect(reader).toHaveText("Early answer");
  expect(
    await reader.evaluate((node) => node.getBoundingClientRect().top),
  ).toBeCloseTo(top, 0);
  await page
    .locator('[aria-label="Answers by model"] [data-row-index="0"]')
    .click();
  await expect(reader).toHaveText("Later answer");
});
