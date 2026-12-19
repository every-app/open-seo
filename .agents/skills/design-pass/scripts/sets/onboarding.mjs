// Hosted mode, signed in as a fresh account (signup.mjs): sign-in pages and the
// four onboarding steps, plus their main in-between states.
const s = (name, path, extra = {}) => ({ name, path, ...extra });
export default [
  s("ob-1-website", "/onboarding?step=0", { wait: ".o-ob-card" }),
  s("ob-1-website-filled", "/onboarding?step=0", {
    wait: ".o-ob-card",
    run: async (page) => {
      const input = page.locator(".o-ob-card input").first();
      await input.fill("harborvine.example");
    },
  }),
  s("ob-2-gsc", "/onboarding?step=1", { wait: ".o-ob-card" }),
  s("ob-3-prefs", "/onboarding?step=2", { wait: ".o-ob-card" }),
  s("ob-4-agent", "/onboarding?step=3", { wait: ".o-ob-card" }),
];
export const signedOut = [
  s("auth-sign-up", "/sign-up"),
  s("auth-sign-up-email", "/sign-up", {
    run: async (page) =>
      page.getByRole("button", { name: /continue with email/i }).click(),
  }),
  s("auth-sign-in", "/sign-in"),
  s("auth-forgot", "/forgot-password"),
];
