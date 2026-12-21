---
title: "PostHog"
description: "Connect a PostHog project to see your organic search traffic in OpenSEO, and let your agent read it alongside Search Console."
---

If your site runs PostHog instead of Google Analytics, connect it to see your organic traffic on the project dashboard and give your agent the same reports. The connection is read-only and uses no credits.

## Connect a project

1. In PostHog, create a [personal API key](https://us.posthog.com/settings/user-api-keys) with **Project: Read** and **Query: Read** access. On EU Cloud, create it at [eu.posthog.com](https://eu.posthog.com/settings/user-api-keys).
2. In OpenSEO, open your project's **Project settings** and choose the **Integrations** tab.
3. Under **Analytics**, click **Connect** next to **PostHog**. If another provider is already connected, click **See all providers** first.
4. Pick your region (US Cloud, EU Cloud or Self-hosted), paste the key and click **Find projects**. For a self-hosted instance, enter its public https address too.
5. Choose the PostHog project and click **Connect**.

You can also start from the **Organic traffic** card on the project dashboard: choose **PostHog** and follow the same steps.

A project can connect PostHog and Google Analytics at once. The active one feeds the dashboard and your agents. Connecting PostHog makes it active, and **Make active** on the Integrations tab switches back.

OpenSEO stores the key encrypted and only uses it to read reports. The connection uses the key of whoever connected it. If that person leaves the organization, the connection is removed and someone else needs to connect it again. Owners and admins can connect, change and disconnect projects. See [Teams](/docs/teams).

## What counts as organic search

OpenSEO uses PostHog's own **Organic Search** channel: sessions that arrived from a search engine with no paid click ID or paid UTM medium. PostHog and Google Analytics group traffic differently, so their numbers won't match exactly.

## PostHog data in the app

The **Organic traffic** card on the project dashboard shows PostHog's organic search over the last 28 days: sessions, visitors, pageviews and bounce rate, with a sessions chart. Days run in the PostHog project's time zone.

## Use your assistant

With [OpenSEO MCP](/docs/mcp) connected, your agent reads PostHog through the same analytics tools it uses for Google Analytics:

- **Organic overview:** sessions, visitors, pageviews, bounce rate and session length against the period before, with a daily or weekly trend.
- **Organic landing pages:** the pages search visitors land on, with the same metrics.
- **Traffic acquisition:** sessions by channel, by referring domain and UTM source and medium, or by campaign.
- **Conversions:** PostHog has no conversion flag, so your agent sees your custom events (event names that don't start with `$`) by event or by landing page, and decides which ones are conversions.
- **Search opportunities:** pages ranking 4th to 20th in Search Console, joined with their PostHog landing-page traffic and ranked by how much they're worth improving.

Google Analytics' ecommerce, site search, audience and measurement health reports have no PostHog version.

## If it doesn't connect

- **"PostHog rejected this key"** means the key is wrong, was deleted, or can't read projects and run queries. Create a new key with **Project: Read** and **Query: Read**.
- **"Use a personal API key"** means you pasted a project API key (it starts with `phc_`). Those can only send events. Personal API keys start with `phx_`.
- **"This key can't see any PostHog projects"** means the key is limited to other projects or another organization. Edit the key's access in PostHog.
- **"OpenSEO can't reach that address"** means the self-hosted address isn't a public https address.
- **"This OpenSEO install can connect PostHog Cloud only"** appears on the Docker edition of OpenSEO, which can't reach a self-hosted PostHog. Connect a PostHog Cloud project instead.

## Self-hosting

On an Every App gateway, the gateway holds one PostHog key for every app, so members only pick the region and project. An owner or admin sets it with `pnpm everyapp secret set POSTHOG_PERSONAL_API_KEY`, using a key with **Project: Read** and **Query: Read** from the region your projects live in. Self-hosted PostHog isn't reachable from there.

Other self-hosted OpenSEO installs encrypt saved PostHog keys with `BETTER_AUTH_SECRET`, the same secret that encrypts Google tokens. The Cloudflare password setup creates one for you. Otherwise, set it to a random string of at least 32 characters (for example `openssl rand -hex 32`) and keep it: changing it makes saved keys unreadable, and each project has to connect PostHog again.
