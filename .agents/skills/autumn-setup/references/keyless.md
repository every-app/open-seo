# Keyless orgs

A keyless org is a real sandbox org with no owner yet. Pushing a catalog, creating customers and billing all work normally. The user claims it later and keeps the same key and data.

- **With the CLI:** `atmn init --keyless` provisions and writes `AUTUMN_SECRET_KEY` to `.env`; `atmn login --claim <email>` starts the claim.
- **Without the CLI:** follow `https://useautumn.com/auth.md`. It is the contract for provisioning, using the key, claiming, errors and rate limits.
- **Calling the API:** request bodies and examples are in the docs (`https://docs.useautumn.com/documentation/getting-started/setup`, `.../gating` and `https://docs.useautumn.com/api-reference`).

Rules that hold either way: never print the key or the claim link, provision once per project, don't rotate the key, and if provisioning or claiming fails, tell the user rather than retrying in a loop.

Pricing and limits change: fetch the linked page instead of trusting a cached copy.
