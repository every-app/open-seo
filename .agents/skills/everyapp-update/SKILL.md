---
name: everyapp-update
description: Update the apps on an Every App gateway (OpenSEO, OpenCRM, OpenAnalytics, OpenMail, OpenScribe), each hosted on the user's Cloudflare account, to their latest releases. Use when the user asks to update, upgrade or redeploy one of those apps or every app on their Every App gateway, or links an app's Cloudflare dashboard page. Also deploys local OpenSEO changes to the gateway. Never use wrangler or the Cloudflare dashboard for this; the Every App CLI is the only deploy path.
metadata:
  internal: true
---

Update the apps that an Every App gateway hosts. The gateway owns each app's
Workers, D1 database and KV on the Cloudflare account, so an update goes
through the Every App CLI and nothing else.

Run `everyapp` with `--json` and read its events: one JSON object per line,
ending in `done` (exit 0), `error` (exit 1) or `action_required` (exit 2). The
protocol is at https://everyapp.com/docs/agent/json.md and every error code,
with its fix, at https://everyapp.com/docs/agent/errors.md. OpenSEO's own
background is in `docs/maintainers/every-app.md`.

## Never

- `wrangler deploy`, `cf deploy`, or `pnpm deploy`, `deploy:selfhost` or
  `deploy:postgres` from this repository: those are OpenSEO's other hosting
  modes.
- Editing an app's Workers in the Cloudflare dashboard. A change made there is
  overwritten by the next deploy.
- `pnpm everyapp` from this repository for an install or deploy. Run the CLI
  from an Every App checkout (`AGENTS.md`: a deploy also updates the Gateway,
  which only a checkout can build).
- `everyapp update` for an app. That command updates the Gateway itself. Run it
  only when the user asks for it.
- Two installs at once. Run them one after another and read each result before
  starting the next.
- A flag that takes something over on your own judgment. When an event's
  `data.authorize` is true, its `data.rerun` adds one (`--force-dns`,
  `--replace-mx`, `--enable-email-routing`, `--yes`, the two
  `--allow-delete-*`): show the user the error and ask before running it.

## Find the Every App checkout

Every command below runs from a clone of
[every-app/every-app](https://github.com/every-app/every-app). Look for one at
`../every-app`, `../private-every-app` and `~/github/every-app`, and confirm it
has `packages/cli/bin/everyapp.js`.

If there is none, stop and tell the user: the update needs that checkout, and
the `everyapp` skill that explains the CLI lives in it too
(`packages/cli/skills/everyapp/SKILL.md`). Read that skill before the first
`everyapp` command of a session.

The first `pnpm everyapp` of a session rebuilds the CLI and prints a line to
stderr. It is not an error, and the JSON events are on stdout only.

## The apps

An app is updated by installing its repository again: `everyapp install` takes
the repository's latest release, the one carrying `everyapp-release.tar.gz`.

| App id      | Name           | Repository                                  | Set after install                             |
| ----------- | -------------- | ------------------------------------------- | --------------------------------------------- |
| `openseo`   | OpenSEO        | https://github.com/every-app/open-seo       | `OPENROUTER_API_KEY`; DataForSEO or treg      |
| `crm`       | OpenCRM        | https://github.com/every-app/open-crm       | Nothing required                              |
| `analytics` | OpenAnalytics | https://github.com/every-app/open-analytics | Nothing: the deploy makes `MAIN_SECRET`       |
| `openmail`  | OpenMail       | https://github.com/every-app/open-mail      | A default AI model and `EMAIL_FROM`           |
| `scribe`    | OpenScribe     | https://github.com/every-app/open-scribe    | `OPENAI_API_KEY`                              |

The app list with each setting is at https://everyapp.com/docs/agent/apps.md.
Check it when `everyapp status` lists an app that is not in this table. A row
here that is not installed is simply absent from the gateway; the gateway holds
what it lists and nothing else.

## Update apps to their latest releases

1. See what is installed. From the checkout:

   ```bash
   pnpm everyapp status --json
   ```

   The `done` event's `data.apps` lists every app on the gateway, each with its
   `status` and `setup`, and `data.accountId` names its Cloudflare account.
   When the login sees several accounts, the run stops with `choose_account`
   and the user picks (the id is in the dashboard URL).

2. Choose the apps. The ones the user named, or when they said every app, each
   one in `data.apps` that is in the table above. Leave out an app that is not
   in the table, such as RepoLens (its repository is not public) or one built
   in-house, and say so in the report. To update one of those, the user clones
   it and runs `everyapp deploy` from its directory.

3. Check each release before deploying anything:

   ```bash
   gh release view --repo every-app/<repository> --json tagName,publishedAt,assets
   pnpm everyapp install https://github.com/every-app/<repository> --dry-run --json
   ```

   The dry run's `done` message names the version it would install, such as
   `would install analytics 0.7.1`; that is what to report. `--dry-run`
   downloads and checks the release and deploys nothing: no gateway and no
   Cloudflare login. If `gh` is not signed in, the dry run is enough. An app
   whose dry run ends in `error` is not updated: note its code and go on to the
   next app.

4. Tell the user which apps you are about to update and to which version, then
   install them one at a time:

   ```bash
   pnpm everyapp install https://github.com/every-app/<repository> --json
   ```

   The install saves a restore point before it migrates the database. To go
   back to a particular release instead of the latest, add
   `/releases/tag/<tag>` to the repository URL.

   After each install, read every `warning` event and the last event:

   - `done`: the app is on the version the dry run named. Move on. The event
     itself names no version, so the dry run's is the one to report.
   - `warning`: the run goes on. One about a missing setting means the app
     won't open until the user sets it (`configure <app>`), even though the run
     ended in `done`: relay it, and count that app as needing setup.
   - `action_required`, exit 2: only the user can go on. Show them `data.url`
     and `data.code` when there is one (the Cloudflare login, enabling R2) and
     run `data.rerun` once they have, unless `data.needsTerminal` is true: then
     the user runs it in their own terminal. When `data.choices` is there, the
     user picks one.
   - `error`, exit 1: look the code up on the errors page before trying
     anything else. `retryable: true` means run `data.rerun` again a few times.
     Otherwise skip this app and note the code and its fix.

   An error about one app (its release, its policy) does not stop the others.
   One about the account or the gateway (`CF_AUTH`, `ACCOUNT_REQUIRED`,
   `install_gateway`) stops the whole update: fix that with the user first.

5. Check the result:

   ```bash
   pnpm everyapp status --json
   ```

   For each app whose `setup.ready` is false, its required settings are unset.
   The user sets them by running `pnpm everyapp configure <app id>` in their
   own terminal, which asks for each value with a hidden prompt. An update
   normally keeps the settings an app already had. Never ask for, print or pass
   a key or secret through the chat.

6. Report one line per app: its name, the release tag installed, or the code
   and fix that stopped it. Then any app that still needs setup and the
   `configure` command for it, and that the user should reload each app to see
   the update.

## Deploy local changes instead

Only when the user asks to deploy their own changes. This publishes whatever is
in the repository's working tree, uncommitted work included, so say what will
be deployed (the branch and `git status --short`) and wait for the user to
confirm.

Run it from the app's own clone, with the path to the checkout found above.
For OpenSEO, from this directory:

```bash
node ../every-app/packages/cli/bin/everyapp.js deploy --json
```

Then run `pnpm everyapp status --json` from the checkout and report as above.
Remind the user that the next update to a release replaces what this deployed.
