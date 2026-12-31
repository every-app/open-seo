# Alchemy preview deployments

OpenSEO preview stages use isolated Cloudflare resources and a shared,
Alchemy-managed Cloudflare Access boundary.

## Security model

- Preview Workers are named `open-seo-<stage>` and served from
  `open-seo-<stage>.<WORKERS_SUBDOMAIN>`.
- One persistent Access application protects
  `open-seo-*.<WORKERS_SUBDOMAIN>` before any preview Worker exists.
- Production uses the unsuffixed `open-seo` Worker on `app.openseo.so` and
  `www.app.openseo.so`. It does not match the preview wildcard and is not
  placed behind preview Access.
- A separate persistent Alchemy stack manages the shared Access boundary. A
  failed preview deploy or teardown therefore cannot remove the gate protecting
  other previews.
- Before sharing any preview, [confirm who can open it](#before-sharing-a-preview).

## Credentials

Alchemy manages Cloudflare credentials itself — nothing credential-shaped goes
in the env files.

- **Locally**, run `pnpm alchemy login deploy/alchemy/alchemy.run.ts` once. Answer yes to
  **Customize OAuth scopes?** and enable `access:write` on top of the defaults
  (the preview Access gate needs it; add `query_cache:write` too if you will
  deploy production — Hyperdrive). The credential is stored globally, and
  later runs — including non-interactive ones — reuse it silently.
- **State** lives in the account's Cloudflare state store (an
  `alchemy-state-store` Worker with embedded SQLite), shared by every machine
  and CI — provision it once with `pnpm alchemy cloudflare bootstrap`. It
  mints an auth token and encryption key into the account Secrets Store;
  local runs cache credentials under `~/.alchemy/`.

## Cloudflare Access configuration

The persistent Access stack creates a self-hosted application with this public
hostname:

```text
open-seo-*.your-subdomain.workers.dev
```

Use the account's Workers subdomain shown under **Workers & Pages**, not the
Zero Trust team domain. Set that full value in `.env.preview` as
`WORKERS_SUBDOMAIN`. Preview URLs derive from it as
`https://open-seo-<stage>.<WORKERS_SUBDOMAIN>` — hosted previews use that as
`BETTER_AUTH_URL`, so check the subdomain before deploying.
Previews in `local_noauth` or `cloudflare_access` mode deploy without
it, since nothing reads `BETTER_AUTH_URL` there; `password` stages read the
subdomain from the account when it is unset.

Set `ACCESS_ALLOWED_EMAILS` to the exact comma-separated emails that may open
previews:

```env
ACCESS_ALLOWED_EMAILS=you@example.com
```

`pnpm preview:access` deploys the persistent Access stack. It always uses
`--adopt`, so it can recover matching infrastructure if local Alchemy state is
lost — safe to re-run any time. Normal preview teardown only destroys the
requested application stage and cannot touch the Access stack.

## Local preview

```sh
pnpm alchemy login deploy/alchemy/alchemy.run.ts  # once — see Credentials above
cp deploy/.env.preview.example .env.preview
pnpm preview:access   # once — the shared Access gate (safe to re-run)
pnpm deploy:preview --stage manual-preview --yes
```

`deploy:preview` builds with Vite's preview mode (`--mode preview` loads
`.env.preview` into the client bundle) and runs `alchemy deploy` against
`.env.preview`; extra flags land on the deploy.
Two alchemy conventions to know: omitting `--stage` targets alchemy's default
per-user stage (`dev_$USER`), and stage `hosted-prod` with `.env.preview` fails
in the stack: production requires hosted auth, Postgres, and existing resource IDs.

Each new preview starts with an empty database. Previews default to
`AUTH_MODE=local_noauth`, so everyone allowed through the gate shares one
auto-created admin account. To test sign-up and sign-in with separate accounts,
use the hosted settings in `deploy/.env.preview.example`, including
`BYPASS_EMAIL_VERIFICATION=true`. Hosted previews have no email binding.
Without the bypass, auth requests return “Missing Better Auth configuration”.
Previews cannot send verification, password reset, invitation or account
deletion emails.

### Before sharing a preview

A login redirect alone cannot tell you which Access application protects
the preview or who can open it. Before sharing the URL, independently
verify these settings in Cloudflare Zero Trust.

1. The Access application is `open-seo preview environments` in the expected
   account. Match its application ID to the shared Access stack.
2. The application's hostname rule covers the exact hostname in the URL you
   plan to share.
3. The effective policies allow only the intended testers. Compare them with
   `ACCESS_ALLOWED_EMAILS` and check for broader allow or bypass policies.

**If protection is absent or you cannot verify it, stop.** Do not share the
URL. Arrange immediate teardown of that stage. Leave the shared Access
application in place.

### Remove a local preview

Use the exact stage name from the deployment. This removes the example stage.

```sh
pnpm destroy:preview --stage manual-preview --yes
```

## Pull requests

Once the target branch has this policy, opening, updating or reopening a PR
does not create or refresh a preview. Normal CI continues. Stacked PRs
targeting older branches may still run the previous workflow until those
branches are updated. Check the target before pushing or closing a PR.
An old preview link may show an outdated build.

While old stages remain, closing or merging a same-repository PR to `main`
in the private repository can remove **only** its existing `pr-<number>`
stage. The cleanup workflow runs trusted base code on `pull_request_target`.
It requires the old GitHub Actions bot deployment comment for that exact
stage, newer than any teardown or reopen. It reads the PR number from
GitHub and never uses a comment URL as input to a command. It leaves the
comment unchanged, so a link can remain after cleanup.

There is no retroactive cleanup for PRs already closed. This workflow
also skips PRs targeting other branches. For those stages, missing markers,
reopens without a fresh preview, or failed cleanup, confirm the stage and
owner before arranging manual teardown as above. Reserve `pr-<number>` for
these old stages. Keep the shared Access stack in place. Once the old stages
are accounted for, remove `preview-cleanup.yml`, `scripts/previous-preview.mjs`
and the cleanup tests. Keep the local preview commands.

## Public-mirror PRs

External (every-app/open-seo) PRs never deploy from CI — fork code must not
run with deploy secrets. Preview one locally instead: the fork's code only
BUILDS, in a detached sibling worktree, and the deploy runs from this trusted
checkout's alchemy stack against the fork's `dist/`. The fork's own deploy
scripts never execute (fork PRs may also predate the alchemy setup entirely).
Read the PR's diff for the build-executable surface first — `package.json`,
the lockfile, `vite.config*`, `scripts/`, `patches/`, `.npmrc` — because
building executes the fork's config code on your machine with `.env.preview`
available.

```sh
git fetch https://github.com/every-app/open-seo.git pull/<pr>/head
git worktree add --detach ../open-seo-pub-<pr> FETCH_HEAD
cp .env.preview ../open-seo-pub-<pr>/
(cd ../open-seo-pub-<pr> && pnpm install --frozen-lockfile && pnpm exec vite build --mode preview)
rm -rf dist && cp -R ../open-seo-pub-<pr>/dist dist
git worktree remove --force ../open-seo-pub-<pr>
pnpm alchemy deploy deploy/alchemy/alchemy.run.ts --env-file .env.preview --stage pub-<pr> --yes
```

[Confirm who can open the preview](#before-sharing-a-preview) before sharing
its URL. Arrange teardown if you cannot verify protection or when the PR is done.

```sh
pnpm destroy:preview --stage pub-<pr> --yes
```

## Production

OpenSEO's hosted production deploys through the manually dispatched
`Deploy production` GitHub workflow (Alchemy stage `hosted-prod`, secrets held
in the GitHub `production` environment). See
[production deployment](production-deployment.md). Local preview deployment commands do
not deploy production.

## Self-hosting on Cloudflare

Self-hosters deploy the same stack under the fixed `selfhost` stage (via
`pnpm deploy:selfhost` — no stage to pass) with their own env file: Alchemy
provisions fresh D1/KV/R2/workflows by name (D1 is the database — no
Postgres/Hyperdrive), plus the Cloudflare Access application
gating the worker (`AUTH_MODE=cloudflare_access` +
`ACCESS_ALLOWED_EMAILS`; `resolveSelfHostAccess` in deploy/alchemy/alchemy.run.ts derives
`TEAM_DOMAIN`/`POLICY_AUD`, or accepts them explicitly for a hand-managed
application). Self-hosters do not need the preview Access wildcard. The
walkthrough lives in docs/SELF_HOSTING_CLOUDFLARE.md.
