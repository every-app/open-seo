# DataForSEO API Key Setup

OpenSEO uses [DataForSEO](https://dataforseo.com/?aff=255379) to fetch SEO data. It's a pay-as-you-go third-party service unaffiliated with OpenSEO. You need an API key to connect OpenSEO to it.

New DataForSEO accounts include $1 of free credit to test with, and the minimum top-up is $50.

## Get your API key

1. Go to [DataForSEO API Access](https://app.dataforseo.com/api-access?aff=255379) (create an account if you don't have one).
2. DataForSEO uses HTTP Basic Authentication. On the API Access page, copy your API login and API password. These are separate API credentials, so they may differ from the email and password you use to sign in to your DataForSEO account.
3. Encode the pair as a base64 string in the format `login:password`:

   `printf '%s' 'YOUR_LOGIN:YOUR_PASSWORD' | base64`

   `printf '%s'` keeps a trailing newline out of the encoded value. If the API Access page shows a credential already labelled "Base64", copy that value directly instead.

4. OpenSEO sends the key as `Authorization: Basic <key>` and prepends the `Basic ` prefix itself, so `DATAFORSEO_API_KEY` should contain only the base64 string.

## Where to set it

Set the value as `DATAFORSEO_API_KEY`:

- **Docker self-hosting:** in `deploy/standalone/.env` (see [`SELF_HOSTING_DOCKER.md`](./SELF_HOSTING_DOCKER.md)), or `.env` for the [older single-container image](./SELF_HOSTING_DOCKER_LEGACY.md).
- **Cloudflare self-hosting:** in `.env.selfhost` (see [`SELF_HOSTING_CLOUDFLARE.md`](./SELF_HOSTING_CLOUDFLARE.md)). Legacy button/Wrangler deployments: as a Worker secret in the dashboard under `Settings` -> `Variables & Secrets`.
- **Local development:** in `.env.local` (see [`LOCAL_DEVELOPMENT.md`](./LOCAL_DEVELOPMENT.md)).

## No DataForSEO account? Use treg

[treg](https://treg.to) is a third-party reseller, unaffiliated with OpenSEO. It sells DataForSEO calls one at a time from a prepaid balance, at DataForSEO's own rates, so you can skip the DataForSEO signup and its $50 minimum top-up. New treg accounts include $1 of free credit.

1. Create a team at [treg.to](https://treg.to) and copy its API token.
2. Set it as `TREG_API_TOKEN` instead of `DATAFORSEO_API_KEY`: in `deploy/standalone/.env` for Docker self-hosting, `.env.selfhost` for Cloudflare self-hosting, or `.env.local` for local development. On an Every App gateway, an owner or admin runs `pnpm everyapp secret set TREG_API_TOKEN` (Gateway 0.4.2 or later).

When both are set, OpenSEO uses `DATAFORSEO_API_KEY`.

treg suits trying OpenSEO and light use. Before you rely on it, know that:

- treg relays only the DataForSEO endpoints in its catalog. As of November 2026 that covers every endpoint OpenSEO calls, but a feature added to OpenSEO later may need `DATAFORSEO_API_KEY` until treg lists its endpoint.
- Your calls run on treg's DataForSEO account, which its other customers share, and treg publishes no request limits. Large rank trackers (thousands of keywords) are sized for a DataForSEO account of your own and are untested through treg.
- Rank tracking cannot check a custom location name when you save a tracker, because that check uses DataForSEO's free sandbox. A name Google does not recognise shows up as failed checks instead.
- When the balance runs out, SEO data requests fail until you top up. The server log says so in a `treg.refused` line.
