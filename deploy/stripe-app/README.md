# OpenSEO Stripe App (Stripe Projects provider)

`stripe-app.json` registers OpenSEO as a Stripe Projects provider. The endpoints it points at live in `src/server/stripe-projects/`; `docs/maintainers/specs/0021-stripe-projects-provider.md` explains them.

## Set up

Commands are checked against Stripe CLI 1.55 (`stripe apps`, `stripe projects` 0.52). Run them signed in to OpenSEO's Stripe account.

1. Publish `https://openseo.so/stripe-projects/llm-context.md` (it ships with the public docs page). The manifest's `llm_context` points at it.

2. Upload the app from this directory. Uploads go to test mode unless `--live` is passed:

   ```bash
   stripe apps upload --live --non-interactive --accept-tos --wait
   ```

   Stripe refuses a version it already has: raise `version` in `stripe-app.json` first, or pass `--app-version`. The CLI rewrites `stripe-app.json` in its own format on every upload, so the file is committed that way and left out of formatting. `pnpm-lock.yaml` is here only because the CLI will not package a directory without a lockfile. The Marketplace listing must use the same image as `icon.png`.

3. Store a value under the Secret Store key the manifest names. Stripe sends it to the token endpoint as the OAuth client secret. OpenSEO authenticates that call by Stripe's signature and the single-use code, and does not check the client id or secret, so any random value works:

   ```bash
   stripe post /v1/apps/secrets --live -d name=oauth_client_secret -d payload=(openssl rand -hex 32) -d "scope[type]"=account
   ```

4. Give production the two Stripe credentials as GitHub production secrets, then deploy. Until one of them is set, every `/api/stripe-projects/` path returns 404.
   - `STRIPE_PROJECTS_API_KEY`: a Stripe API key for the account that owns the app. OpenSEO uses it only to fetch the public keys that verify `Stripe-Signature-V2`, the current signature. Without it, requests are verified by the legacy signature alone.
   - `STRIPE_PROJECTS_SIGNING_SECRET`: the app's secret from the app's page in the Stripe Dashboard (`absec_...`). It verifies the legacy `Stripe-Signature`, which is accepted whenever the newer one does not pass. While this secret is set either signature is enough; remove it to make `Stripe-Signature-V2` the only one accepted, once production has taken Stripe traffic without logging `stripe-projects signature check failed`.

5. Fill in the Marketplace listing: the same icon, subtitle, privacy policy (`https://openseo.so/privacy`), terms (`https://openseo.so/terms-and-conditions`), support channel with a response time, and test instructions.

6. Ask Stripe (`projects-provider-support@stripe.com`) to put OpenSEO in the `dev` or `testing` catalog. Then test against production from an empty directory, with a Stripe account other than the one that owns the app:

   ```bash
   stripe projects init openseo-test
   stripe projects catalog openseo
   stripe projects add openseo/api
   stripe projects env show
   stripe projects open openseo
   stripe projects rotate openseo/api
   stripe projects remove openseo/api
   ```

   Check what `add` wrote to `.env`: the public docs page and `llm-context.md` name the variables `OPENSEO_API_KEY` and `OPENSEO_API_MCP_URL`, and Stripe's spec does not say how it names them.

7. Submit the app for review.

## What OpenSEO implements

- Account requests: the agentic OAuth code exchange only. Stripe must list `email` in `kyc.verified_fields`; otherwise the request is refused. There is no browser sign-in flow.
- One free service, `api`. Paid plans are not sold through Stripe Projects.
- Remove (`resources:deprovision`), rotate, dashboard deep links and health. Updating a resource to another service, linking existing resources and pushing resource changes to Stripe are not implemented, so the manifest does not ask for `provisioning_resource_write`.
