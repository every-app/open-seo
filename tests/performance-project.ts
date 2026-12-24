import {
  expect,
  test as base,
  type Locator,
  type Page,
} from "@playwright/test";

export async function openProject(page: Page) {
  await page.goto("/");
  await page.waitForURL(/\/p\/[^/]+\/?$/);
  return new URL(page.url()).pathname.replace(/\/$/, "");
}

// Discover the project once outside the measured browser contexts. Opening
// "/" would start the dashboard's data requests and warm the HTTP cache.
export const test = base.extend<{}, { project: string }>({
  project: [
    async ({ browser }, use, workerInfo) => {
      const page = await browser.newPage({
        baseURL: workerInfo.project.use.baseURL,
      });
      let path: string;
      try {
        await page.goto("/projects");
        path = await page
          .locator('a[href^="/p/"][href$="/settings"]')
          .first()
          .evaluate((link: HTMLAnchorElement) =>
            link.pathname.replace(/\/settings$/, ""),
          );
      } finally {
        await page.close();
      }
      await use(path);
    },
    { scope: "worker" },
  ],
});

// Start at navigation (including hydration) or a click within the same page.
// Require real data in the viewport and allow one more frame to paint it.
export async function expectFirstResult(
  result: Locator,
  feature: string,
  start = 0,
) {
  // Locator assertions back off to one-second intervals. Waiting for the
  // first match that way can report a 1.6 s paint as 2.2 s. Check for the
  // actual content about once per frame before verifying its position.
  await expect
    .poll(() => result.isVisible(), {
      intervals: [16],
      timeout: 3000,
      message: `Waiting for visible ${feature} data`,
    })
    .toBe(true);
  await expect(result).toBeInViewport({ ratio: 0.9 });
  const elapsed = await result
    .page()
    .evaluate(
      (from) =>
        new Promise<number>((resolve) =>
          requestAnimationFrame(() =>
            resolve(Math.round(performance.now() - from)),
          ),
        ),
      start,
    );
  console.log(feature, "time to visible data (ms)", elapsed);
  expect(elapsed).toBeLessThan(2000);
}
