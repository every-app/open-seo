// Pages a first look doesn't reach: detail pages, sub-pages and long lists.
// Seeded noauth server; {project} is the seeded project with tracking data.
// Reports use the seeded demo projects that have them (Yearli: 104, Greenhow: 4).
// The audit issues page needs a Lighthouse result in the local DB and R2.
// SEO Wrapped isn't here: only hosted production turns its flag on, so a
// local server shows its pages as not found.
const p = (name, path, extra = {}) => ({ name, path, ...extra });
const YEARLI = "9a81880e-c925-4b08-bcca-b83371a4f495";
const GREENHOW = "2d004d8c-fc9f-4de8-a980-368a76d3a65c";

async function settle(page) {
  await page.waitForTimeout(1500);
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

async function openFirst(page, selector) {
  await settle(page);
  await page.locator(selector).first().click();
  await settle(page);
}

const REPORT_LINK = 'a[href*="/reports/"]:not([href$="/templates"])';

export default [
  p("reports-many", `/p/${YEARLI}/reports`),
  p("reports-few", `/p/${GREENHOW}/reports`),
  p("report", `/p/${YEARLI}/reports`, {
    run: (page) => openFirst(page, REPORT_LINK),
  }),
  p("report-templates", `/p/${YEARLI}/reports/templates`),
  p(
    "audit-issues",
    "/p/{project}/audit/issues/design-seed-lh-mobile?auditId=74a91f5f-f6bd-4733-89db-882d15eddcc2",
  ),
  p("prompt-research", "/p/{project}/ai-visibility/research"),
  p(
    "prompt-detail",
    "/p/{project}/ai-visibility/prompts/c0c810c9-57c2-4a67-a151-9273a1f750a2",
  ),
  p("settings-context", "/p/{project}/settings/context"),
  p("settings-integrations", "/p/{project}/settings/integrations"),
];
