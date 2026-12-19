// Pages with results, for the seeded project (noauth server with
// VITE_E2E_KEYWORD_FIXTURES / VITE_E2E_DOMAIN_FIXTURES). Each shot opens a
// page and does what a user does to get results on screen.
const p = (name, path, extra = {}) => ({ name, path, ...extra });

async function search(page, selector, text) {
  const input = page.locator(selector).first();
  await input.fill(text);
  await input.press("Enter");
  await page.waitForTimeout(2500);
  await page
    .waitForFunction(
      () =>
        !document.querySelector(
          ".o-skeleton, .o-skel, .o-ghost, .animate-pulse, [data-slot=skeleton], [aria-busy=true]",
        ),
      null,
      { timeout: 15000 },
    )
    .catch(() => {});
}

async function openFirstRow(page, selector = ".o-tbody .o-row") {
  // Skeletons use the same rows, so wait for them to go before clicking.
  await page
    .waitForFunction(
      () =>
        !document.querySelector(
          ".o-skeleton, .o-skel, .o-ghost, .animate-pulse, [data-slot=skeleton], [aria-busy=true]",
        ),
      null,
      { timeout: 15000 },
    )
    .catch(() => {});
  await page.locator(selector).first().click();
  await page.waitForTimeout(2500);
  await page
    .waitForFunction(
      () =>
        !document.querySelector(
          ".o-skeleton, .o-skel, .o-ghost, .animate-pulse, [data-slot=skeleton], [aria-busy=true]",
        ),
      null,
      { timeout: 15000 },
    )
    .catch(() => {});
}

export default [
  p("keywords-results", "/p/{project}/keywords", {
    run: (page) => search(page, ".o-q textarea, .o-q input", "seo tools"),
  }),
  p("domain-results", "/p/{project}/domain", {
    run: (page) => search(page, ".o-q input, .o-q textarea", "openseo.so"),
  }),
  p("rank-tracker", "/p/{project}/rank-tracking", {
    run: (page) => openFirstRow(page),
  }),
  p("audit-results", "/p/{project}/audit", {
    run: (page) => openFirstRow(page),
  }),
  // Local SEO lists businesses as links, not table rows.
  p("local-tracker", "/p/{project}/local-seo", {
    run: (page) => openFirstRow(page, ".o-ls-biz-link"),
  }),
  p("prompt-tracking", "/p/{project}/ai-visibility"),
  p("saved", "/p/{project}/saved"),
  p("context", "/p/{project}/context"),
  p("project-settings", "/p/{project}/settings"),
];
