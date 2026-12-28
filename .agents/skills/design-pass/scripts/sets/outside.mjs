// Screens outside the app that the onboarding set doesn't reach: password
// reset, email verification, sign-in errors, the AI-app connect page, Stripe
// Projects login and the 404. Signed out, against the hosted server
// (`--base http://localhost:3152`). No email is sent and nothing is created:
// the forms aren't submitted and the connect page's guest request is held.
const p = (name, path, extra = {}) => ({ name, path, ...extra });

async function settle(page) {
  await page.waitForTimeout(1200);
  await page
    .waitForFunction(
      () => !document.querySelector(".o-skeleton, .o-ghost, [aria-busy=true]"),
      null,
      { timeout: 10000 },
    )
    .catch(() => {});
}

export default [
  p("reset-no-token", "/reset-password", { run: settle }),
  p("reset-form", "/reset-password?token=design-token", { run: settle }),
  p("reset-error", "/reset-password?error=INVALID_TOKEN", { run: settle }),
  p("verify-sent", "/verify-email?email=design%40example.com", { run: settle }),
  p(
    "verify-expired",
    "/verify-email?error=token_expired&email=design%40example.com",
    { run: settle },
  ),
  p("verify-invalid", "/verify-email?error=invalid_token", { run: settle }),
  p("auth-error", "/auth-error?error=access_denied", { run: settle }),
  p("auth-error-plain", "/auth-error", { run: settle }),
  p("keep-account", "/auth-error?error=ACCOUNT_DELETION_KEEPABLE", {
    run: settle,
  }),
  p("connect", "/sign-in", {
    // The guest request never answers, so the page holds its first state.
    run: async (page) => {
      await page.route("**/api/oauth/guest", () => {});
      await page.goto(new URL("/connect?client_id=design", page.url()).href);
      await page.waitForTimeout(2500);
    },
  }),
  p("stripe-login", "/stripe-projects/login", { run: settle }),
  p("stripe-expired", "/stripe-projects/login?token=expired", { run: settle }),
  p("not-found", "/no-such-page", { run: settle }),
];
