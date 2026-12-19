import { sort } from "remeda";
import { expect, test, type Page } from "@playwright/test";
import { openProject } from "./performance-project";

test("a previous build reloads once before reading an incompatible server response", async ({
  page,
}) => {
  const project = await openProject(page);
  let newer = false;
  let navigations = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      navigations++;
  });
  await page.route("**/_serverFn/**", async (route) => {
    if (newer || !route.request().postData()?.includes("progressive"))
      return route.continue();
    newer = true;
    await route.fulfill({
      status: 409,
      headers: { "x-openseo-build": "next-release" },
      body: "This page is out of date.",
    });
  });
  await page
    .goto(project + "/keywords?q=compatibility&loc=2840")
    .catch((error) => {
      // A reload can interrupt the initial navigation.
      if (!String(error).includes("ERR_ABORTED")) throw error;
    });
  await expect.poll(() => navigations).toBe(2);
  await expect(
    page.getByRole("table", { name: "Keyword ideas" }),
  ).toBeVisible();
  expect(navigations).toBe(2);
});

test("a search without streaming support still receives the original rows", async ({
  page,
}) => {
  const project = await openProject(page);
  // Exercise the deployed handler using the previous client's contract.
  // The validator ignores unknown names, so we can omit the opt-in without
  // depending on TanStack's internal serialization of boolean values.
  await page.route("**/_serverFn/**", async (route) => {
    const body = route.request().postData();
    if (!body?.includes('"progressive"')) return route.continue();
    return route.continue({
      postData: body.replace('"progressive"', '"unused"'),
    });
  });
  const response = page.waitForResponse(
    (r) => r.request().postData()?.includes('"legacy-search"') === true,
  );
  await page.goto(project + "/keywords?q=legacy-search&loc=2840");
  const result = await response;
  expect(result.headers()["content-type"]).toContain("application/json");
  expect(await result.text()).not.toContain("keyword-browser:");
  await expect(
    page.getByRole("table", { name: "Keyword ideas" }),
  ).toContainText("legacy-search tools");
});

test("large searches preview, select across the viewport and restore only after authorization", async ({
  page,
}) => {
  test.setTimeout(90000);
  const project = await openProject(page);
  await page.evaluate(() =>
    localStorage.setItem("keyword-research-table-page-size", "500"),
  );
  // A fast final response can remove the short-lived preview between
  // Playwright polls. Observe the commit inside the page instead.
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const preview = document.querySelector(
        '[aria-label="First keyword matches"]',
      );
      if (!preview) return;
      document.documentElement.dataset.firstMatches = preview.textContent ?? "";
      observer.disconnect();
    });
    observer.observe(document, { subtree: true, childList: true });
  });
  await page.goto(project + "/keywords?q=performance&loc=2840&kLimit=500");
  const table = page.getByRole("table", { name: "Keyword ideas" });
  const preview = page.getByRole("table", { name: "First keyword matches" });
  await expect(page.locator("html")).toHaveAttribute(
    "data-first-matches",
    /performance tools/,
  );
  await expect(table).toHaveAttribute("aria-rowcount", "501");
  await expect(preview).toHaveCount(0);
  await expect
    .poll(() => table.locator(".o-tbody .o-row").count())
    .toBeLessThan(40);
  const row = (index: number) => table.locator(`[data-row-index="${index}"]`);
  await row(0).focus();
  await page.keyboard.press("End");
  await expect(row(499)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(row(0)).toBeFocused();
  for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowDown");
  await expect(row(25)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(row(25)).toHaveAttribute("aria-selected", "true");
  await page
    .locator(".o-scroll")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(row(499)).toBeInViewport();
  await row(499)
    .getByRole("checkbox")
    .click({ modifiers: ["Shift"] });
  await expect(page.getByText("475 selected", { exact: true })).toBeVisible();
  const repeat = page.waitForResponse(
    (response) =>
      response.request().postData()?.includes("keyword-browser:") === true,
  );
  await page.reload();
  expect(await (await repeat).text()).toContain('"reuse"');
  await expect(table).toHaveAttribute("aria-rowcount", "501");
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-first-matches",
    /.+/,
  );

  // Put a valid result for a different market under the original key. A
  // browser lookup alone must never authorize it.
  await page.goto(project + "/keywords?q=performance&loc=2826&kLimit=500");
  await expect(table).toHaveAttribute("aria-rowcount", "501");
  await page.waitForFunction(async () => {
    const cache = await caches.open("openseo-keyword-results");
    return (await cache.keys()).length === 2;
  });
  await page.evaluate(async () => {
    const cache = await caches.open("openseo-keyword-results");
    const [original, otherMarket] = await cache.keys();
    const other = await cache.match(otherMarket);
    if (!other) throw new Error("Missing second market");
    await cache.put(original, other);
  });
  await page.goto(project + "/keywords?q=performance&loc=2840&kLimit=500");
  await expect(page.locator("html")).toHaveAttribute(
    "data-first-matches",
    /performance tools/,
  );
  await expect(row(0)).toContainText("performance");
  await expect(table).toHaveAttribute("aria-rowcount", "501");
});

test("recent searches preserve the options that identify paid results", async ({
  page,
}) => {
  const project = await openProject(page);
  await page.goto(
    project +
      "/keywords?q=history&mode=ideas&kLimit=300&cs=true&grp=true&loc=2840",
  );
  await expect(
    page.getByRole("table", { name: "Keyword ideas" }),
  ).toBeVisible();
  await page.getByTestId("keyword-research-recent-searches").click();
  const link = page.getByRole("link", { name: /^history US/ });
  await expect(link).toBeVisible();
  const params = new URL(
    await link.evaluate((el: HTMLAnchorElement) => el.href),
  ).searchParams;
  expect(Object.fromEntries(params)).toMatchObject({
    mode: "ideas",
    kLimit: "300",
    cs: "true",
    grp: "true",
    loc: "2840",
  });
});

test("keyword selection stays within the interaction budget on a 500-row page", async ({
  page,
}) => {
  test.setTimeout(90000);
  const project = await openProject(page);
  await page.evaluate(() =>
    localStorage.setItem("keyword-research-table-page-size", "500"),
  );
  await page.goto(project + "/keywords?q=selection&loc=2840&kLimit=500");
  const table = page.getByRole("table", { name: "Keyword ideas" });
  await expect(table).toHaveAttribute("aria-rowcount", "501");
  await table
    .locator('[data-row-index="0"]')
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 3 });
  // Measure from a real input event through the next rendered frame. Do
  // not charge Playwright's actionability checks or the network to the app.
  const times: number[] = [];
  const first = table.locator('[data-row-index="0"]');
  const box = first.getByRole("checkbox");
  for (let i = 0; i < 12; i++) {
    await box.evaluate((el) => {
      el.addEventListener(
        "click",
        (e) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              el.setAttribute(
                "data-click-ms",
                String(performance.now() - e.timeStamp),
              );
            }),
          );
        },
        { once: true, capture: true },
      );
      el.removeAttribute("data-click-ms");
    });
    await box.click();
    await expect(first).toHaveAttribute("aria-selected", String(i % 2 === 0));
    await expect(box).toHaveAttribute("data-click-ms", /\d+/);
    if (i >= 2) times.push(Number(await box.getAttribute("data-click-ms")));
  }
  const p75 = sort(times, (a, b) => a - b)[Math.ceil(times.length * 0.75) - 1];
  console.log("Keyword row click to second frame (ms)", { times, p75 });
  expect(p75).toBeLessThan(100);
});

// Start at Enter for both searches. The repeat includes the browser cache
// read, the authorization round trip and the brief hold to check for leaks.
async function timeNextSearch(page: Page, mode: "preview" | "repeat") {
  await page.evaluate((repeat) => {
    document.addEventListener(
      "keydown",
      (event) => {
        function check() {
          // The data arrives in waves. Record the position before any real
          // rows paint, even when the first response beats Playwright.
          if (!repeat && !document.documentElement.dataset.ideasTop) {
            const skeleton = document.querySelector(
              ".o-panel.o-results[aria-busy] .o-skeleton",
            );
            if (skeleton)
              document.documentElement.dataset.ideasTop = String(
                skeleton.getBoundingClientRect().top + scrollY,
              );
          }
          const result = document.querySelector(
            repeat
              ? '[data-result="overview"] .o-v'
              : '[aria-label="First keyword matches"] [data-row-index="0"]',
          );
          const label = repeat ? document.querySelector("#kw-title") : result;
          const ready = repeat
            ? result?.textContent?.replace(/\D/g, "") === "288431" &&
              document
                .querySelector(".o-serp-list li")
                ?.textContent?.includes("example.org")
            : /\d/.test(result?.textContent ?? "");
          if (
            !result ||
            !ready ||
            !label?.textContent?.toLowerCase().includes("speed check") ||
            !result.checkVisibility({
              checkOpacity: true,
              checkVisibilityCSS: true,
            })
          ) {
            requestAnimationFrame(check);
            return;
          }
          const { top, bottom, left, width, height } =
            result.getBoundingClientRect();
          if (
            top < 0 ||
            bottom > innerHeight ||
            height <= 0 ||
            !result.contains(
              document.elementFromPoint(left + width / 2, top + height / 2),
            )
          ) {
            requestAnimationFrame(check);
            return;
          }
          requestAnimationFrame(() => {
            if (result.isConnected)
              document.documentElement.dataset.visibleMs = String(
                Math.round(performance.now() - event.timeStamp),
              );
          });
        }
        requestAnimationFrame(check);
      },
      { once: true, capture: true },
    );
  }, mode === "repeat");
}

for (const viewport of [
  { width: 1280, height: 600 },
  { width: 390, height: 720 },
]) {
  test(`first keyword data is visible within budget at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const project = await openProject(page);
    const field = page.getByRole("textbox", { name: "Keywords", exact: true });
    const ranks = page.locator(".o-serp-list li").first();
    const full = page.getByRole("table", { name: "Keyword ideas" });
    const calls: string[] = [];
    page.on("request", (request) => {
      const body = request.postData();
      if (
        body?.includes('"depth"') &&
        body.toLowerCase().includes("speed check")
      )
        calls.push(body);
    });
    await page.goto(project + "/keywords");
    await field.fill("speed check");
    await timeNextSearch(page, "preview");
    await field.press("Enter");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-visible-ms", /\d+/, {
      timeout: 3000,
    });
    const first = Number(await html.getAttribute("data-visible-ms"));
    console.log("Enter to visible matches (ms)", { viewport, first });
    // Fast leg finishes at 250 ms, slow leg at 1.5 s.
    expect(first).toBeLessThan(800);
    await expect(ranks).toContainText("example.org");
    await expect(full).toHaveCount(0);
    const ideasTop = Number(await html.getAttribute("data-ideas-top"));
    const gridTop = () =>
      page
        .locator(".o-panel.o-results > .o-tbl")
        .evaluate((node) => node.getBoundingClientRect().top + scrollY);
    expect(ideasTop).toBeGreaterThan(0);
    expect(Math.abs((await gridTop()) - ideasTop)).toBeLessThanOrEqual(2);
    await expect(full).toBeVisible();
    expect(Math.abs((await gridTop()) - ideasTop)).toBeLessThanOrEqual(2);
    expect(calls).toHaveLength(1);
    await expect(
      page.getByRole("button", { name: "Load top 100" }),
    ).toBeVisible();

    // The second page load loses all in-memory data. Hold the server's
    // authorization response to prove that neither persisted view leaks.
    await page.waitForFunction(
      async () =>
        (await (await caches.open("openseo-keyword-rankings")).keys()).length >
        0,
    );
    await page.goto(project + "/keywords");
    await field.fill("Speed Check");
    let release!: () => void;
    const authorized = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/_serverFn/**", async (route) => {
      if (route.request().postData()?.includes("keyword-browser:"))
        await authorized;
      await route.continue();
    });
    const restoring = page.waitForRequest(
      (request) => request.postData()?.includes("keyword-browser:") === true,
    );
    const reuse = page.waitForResponse(
      (response) =>
        response.request().postData()?.includes("keyword-browser:") === true,
    );
    await timeNextSearch(page, "repeat");
    await field.press("Enter");
    await restoring;
    try {
      await expect(
        page.locator("#kw-title, [data-result='overview']"),
      ).toHaveCount(0);
      await expect(ranks).toHaveCount(0);
    } finally {
      release();
    }
    expect(await (await reuse).text()).toContain('"reuse"');
    await expect(html).toHaveAttribute("data-visible-ms", /\d+/, {
      timeout: 3000,
    });
    const restored = Number(await html.getAttribute("data-visible-ms"));
    console.log("Enter to authorized volume and ranking data (ms)", {
      viewport,
      restored,
    });
    expect(restored).toBeLessThan(500);
    await expect(full).toBeVisible();
    await expect(ranks).toContainText("example.org");
    expect(calls).toHaveLength(1);
  });
}
