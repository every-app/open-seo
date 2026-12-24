# Embed links

## Status

Accepted. Builds on public share links (`specs/0014-public-share-links.md`) and the app’s report components.

## What it does

- Owners and admins manage links in Project settings → Integrations. One switch enables all reports or revokes every link.
- A dropdown selects a single report or an overview of all enabled reports. The two Search Console options open the same report with a different search scope. Viewers can switch scopes in either view.
- The pages are live and read-only. Viewers can switch trackers and devices, sort, page, change Search Console views and refresh. Nothing they do changes the project or spends credits.
- Any site can frame the pages. Agencies frame them from their own white-label domains, so there is no allowlist to keep.
- Turning the switch off revokes every URL; turning it on again mints a new token. The link also stops answering when its creator leaves the organization or can no longer manage integrations, and erasing the creator deletes it.
- Like share links, embed links need a deployment with its own accounts, so they are refused under Cloudflare Access and no-auth self-hosting.

## How it works

The standalone document mounts read-only versions of the app’s report components. They use the same charts, tables and read services as the signed-in pages. The public page supplies its own data queries and omits editing, billing and navigation actions.

Each project has one revocable token. The server stores and matches the full versioned token. Previously issued tokens keep access to Rank Tracking and Search Console only. Enabling sharing again issues a fresh token that also covers Saved Keywords and Prompt Tracking.

The page and data routes check the token, project, creator permissions and enabled reports on every request. The server accepts only the report reads used by the components. It takes the project from the link and validates filters with the same schemas as the app. Disabled or revoked links return the same unavailable message. Rate limits protect the project’s Google quota.

## Alternatives considered

- Dedicated dashboard widgets would drift from the app as reports change.
- Framing the signed-in app: every app page refuses framing to prevent clickjacking, session cookies are SameSite=Lax and blocked in third-party frames by Safari, and Google sign-in refuses to load in a frame.
- Letting share links be framed: a report is a snapshot an agent wrote, so it can't refresh, and the request was for live data.
- Native GoHighLevel widgets by writing data into GoHighLevel custom objects: a per-sub-account OAuth integration and sync job, and its dashboard charts only count, sum and average, which can't show a keyword's position over time.
- A GoHighLevel marketplace app with SSO: worth it only for one-click install or knowing who is viewing; its custom pages are iframes too, so it could serve these same pages later.
- Listing every embed URL on the settings page: the list grows with each view. A picker shows one URL at a time, as analytics tools' embed builders do.
- An Embed button on each page: most users never embed, so it would be noise in every header.
- A token per view, or several named links per project: more to manage and revoke, for no access difference while a project is one client.
- A per-dashboard frame-ancestors allowlist: each agency's white-label domain differs, and a read-only page has no action to protect.

## Not in scope

Starting rank checks or any other paid call from an embed, more than one link per project, per-widget links that differ in access, branding controls, view counts, a GoHighLevel marketplace listing and new MCP tools.
