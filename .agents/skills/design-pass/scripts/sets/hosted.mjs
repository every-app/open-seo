// Hosted mode, signed in as an account that finished onboarding
// (signup.mjs --finish): account, billing and plan pages, plus the app's
// menus and dialogs. Nothing here runs a paid action.
const s = (name, path, extra = {}) => ({ name, path, ...extra });

// Open something by its accessible name; a missing control leaves the page as
// it is, so one renamed button doesn't fail the round.
const open = (role, name) => async (page) => {
  const target = page.getByRole(role, { name }).first();
  if (await target.count()) {
    await target.click();
    await page.waitForTimeout(600);
  }
};

// Phones keep the sidebar in a drawer: open it before using its menus.
const openSidebar = async (page) => {
  if ((page.viewportSize()?.width ?? 1280) >= 768) return;
  await page
    .getByRole("button", { name: /toggle sidebar/i })
    .first()
    .click();
  await page.waitForTimeout(400);
};

export default [
  s("home", "/"),
  s("projects", "/projects"),
  s("projects-new", "/projects", { run: open("button", /new project/i) }),
  s("dashboard", "/p/{project}"),
  s("project-settings", "/p/{project}/settings"),
  s("settings", "/settings"),
  s("organization", "/settings/organization"),
  s("organization-invite", "/settings/organization", {
    run: open("button", /invite/i),
  }),
  s("billing", "/billing"),
  s("fix-payment", "/billing/fix-payment"),
  s("subscribe", "/subscribe"),
  s("support", "/support"),
  s("ai", "/ai"),
  s("help-dataforseo", "/help/dataforseo-api-key"),
  s("help-openrouter", "/help/openrouter-api-key"),
  s("account-menu", "/p/{project}", {
    run: async (page) => {
      await openSidebar(page);
      await open("button", /account menu/i)(page);
    },
  }),
  s("project-switcher", "/p/{project}", {
    run: async (page) => {
      await openSidebar(page);
      await page
        .locator("[data-sidebar=header] button:visible")
        .first()
        .click();
      await page.waitForTimeout(600);
    },
  }),
];
