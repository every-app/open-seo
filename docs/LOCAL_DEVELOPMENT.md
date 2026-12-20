# Local Development

## Prerequisites

- Node.js 20+
- [Corepack](https://nodejs.org/api/corepack.html) (bundled through Node.js 24; install it separately on Node.js 25+)
- A DataForSEO account/API credentials (or a [treg token](./DATAFORSEO_API_KEY.md#no-dataforseo-account-use-treg))

## Local Development Workflow

```sh
# Activates the exact pnpm version declared in package.json.
corepack enable
pnpm install --frozen-lockfile

# Run once per fresh local DB
pnpm run db:migrate:local
```

Verify that `pnpm --version` reports the version declared by the
`packageManager` field in `package.json`. An older global pnpm may reject
the repository's lockfile as incompatible.

Configure `.env.local`:

1. `cp .env.example .env.local`
2. Add `DATAFORSEO_API_KEY` as a base64-encoded `login:password` value:

   `printf '%s' 'YOUR_LOGIN:YOUR_PASSWORD' | base64`

3. Set `AUTH_MODE=local_noauth` for normal local development.

Run locally:

```sh
# Option 1
pnpm run dev

# Option 2 (Recommended)
# This log file makes it easier for your coding agent to debug.
mkdir .logs
touch .logs/dev-server.log

# This command uses portless, which is great for worktrees. It also pipes logs to that fixed file, which is helpful for agent debugging output.
pnpm dev:agents
```

`pnpm dev:agents` runs through [portless](https://github.com/vercel-labs/portless) at `http://open-seo.localhost:1355` by default.

When using a git worktree, [portless](https://github.com/vercel-labs/portless) prefixes the branch name, for example `http://feature-name.open-seo.localhost:1355`.

Local SEO maps need a Google Maps server key. Follow
[Google Maps setup](./GOOGLE_MAPS_SETUP.md) to enable the Map Tiles API and set
`GOOGLE_MAPS_API_KEY`.

## Report share images

To test a real report end to end, run the app with `AUTH_MODE=hosted`, share a
local report, and open its `/s/<token>/og.png` URL. Inspect the share page's
initial HTML for `og:image` and `twitter:image`, then revoke the share and check
that the image returns 404. Report saves and changes to the displayed project
hostname update the image URL's version. If rendering fails for a valid share,
the image route redirects to the existing OpenSEO marketing card.
Social platforms may retain their own previews; our image responses are
`no-store` and check access on each request. An actual social crawler needs a
publicly reachable page and image; the Access-protected preview environment
supports manual inspection but cannot be fetched by those crawlers.

## Website and BadSEO

The marketing website (`web/`) and audit test site (`tests/badseo/`) are separate
pnpm projects with their own lockfiles. The root install does not install their
dependencies. From the repository root, install the project you plan to work on:

```sh
# Marketing website
pnpm --dir web install --frozen-lockfile
pnpm --dir web run dev
# Validate website changes
pnpm --dir web run types:check
pnpm --dir web run build

# Audit test site (keep the root dependencies installed for its audit harness)
pnpm --dir tests/badseo install --frozen-lockfile
pnpm --dir tests/badseo run dev
# Validate BadSEO changes
pnpm --dir tests/badseo run build
```

Run BadSEO's audit harness from another terminal while its dev server is running:

```sh
pnpm --dir tests/badseo run audit http://localhost:8787
```

Use the root formatter for BadSEO; the website has its own formatter:

```sh
# From the repository root
pnpm exec prettier --write "tests/badseo/**/*.{ts,tsx,json,jsonc,md}"
pnpm --dir web run format:write
```

See [BadSEO's README](../tests/badseo/README.md) for fixture and audit instructions.

## Database Commands

Generate migration:

```sh
pnpm run db:generate
```

Migrate local DB:

```sh
pnpm run db:migrate:local
```

### Adding tables in a fork

Upstream migrations are numbered in sequence, so a table added to a fork with
`pnpm db:generate` takes the number of upstream's next migration. The next
upstream release then conflicts with it in both migration journals, and renaming
the fork's migration makes installs that track migrations by file name (wrangler,
Alchemy, Every App, the Docker runtime) run it again. Fork tables therefore keep
migrations of their own:

1. Define the table in `src/db/fork/<name>.schema.ts` (SQLite) and
   `src/db/fork/pg/<name>.schema.ts` (Postgres), and export both from
   `src/db/fork/d1/schema.ts` and `src/db/fork/pg/schema.ts`. Upstream ships
   those two files empty and never adds to them, so a merge leaves them alone.
2. Run `pnpm db:generate:fork`. It writes the fork journals under
   `drizzle/sqlite-fork` and `drizzle/pg-fork`, then mirrors each SQLite
   migration into `drizzle/sqlite` as a 9000-series file (`9000_<name>.sql`,
   `9001_<name>.sql`). The D1 appliers order files by number, so fork migrations
   run after upstream's, and their names never change across merges.
   `pnpm db:migrate:pg` applies the fork journal too, in its own
   `__drizzle_migrations_fork` table.
3. Take the tables from the fork barrel in the code you add:

   ```ts
   import { fork } from "@/db/fork/schema";

   const { myTable } = fork;
   ```

`pnpm db:check` fails when the two dialects disagree, when a fork table shares
an upstream table's name, or when `drizzle/sqlite` no longer mirrors
`drizzle/sqlite-fork`. Write fork migrations the way
[`docs/maintainers/sqlite-migrations.md`](./maintainers/sqlite-migrations.md)
describes; the cascading-drop check covers the mirrored files.

If a fork already shipped a table with a numbered migration, delete that
migration and its journal entries (upstream's journals win on the next merge),
move the table under `src/db/fork`, and generate. Installs that already ran the
old file by name will run the 9000-series file too, so make that first fork
migration safe to repeat: `CREATE TABLE IF NOT EXISTS` and
`CREATE INDEX IF NOT EXISTS`.

## Postgres backend (optional)

D1 (SQLite) is the default. To run against Postgres locally instead — the opt-in
backend for installs that outgrow D1 — see
[`LOCAL_POSTGRES.md`](./LOCAL_POSTGRES.md).

## Auth Modes

- `AUTH_MODE=cloudflare_access` (default): validates Cloudflare Access JWTs (`cf-access-jwt-assertion`) using `TEAM_DOMAIN` + `POLICY_AUD`.
- `AUTH_MODE=local_noauth`: local trusted mode, no auth check, injects `admin@localhost`.
- `AUTH_MODE=hosted`: Better Auth-backed email/password mode. Requires Better Auth schema generation plus `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`.

Dev scripts do not set `AUTH_MODE`, so you can test another mode by changing it in `.env.local`.

For Cloudflare deployments, ensure Cloudflare Access is enabled on your Worker route/domain and provide `TEAM_DOMAIN` + `POLICY_AUD` in environment variables.
