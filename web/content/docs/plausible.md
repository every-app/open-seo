---
title: "Plausible"
description: "Connect a Plausible site to see your organic search traffic and goals in OpenSEO, and let your agent read them alongside Search Console."
---

If your site runs Plausible, on Plausible Cloud or Community Edition, connect it to see your organic traffic on the project dashboard and give your agent the same reports. The connection is read-only and uses no credits.

OpenSEO reads Plausible through its Stats API. On Plausible Cloud the Stats API is part of the Business plan. Community Edition needs version 3.0 or later.

## Connect a site

1. In Plausible, open **Account settings**, then **API keys**, and create a **Stats API** key. A Stats API key can only read stats.
2. In OpenSEO, open your project's **Project settings** and choose the **Integrations** tab.
3. Under **Analytics**, click **Connect** next to **Plausible**. If another provider is already connected, click **See all providers** first.
4. Pick **Plausible Cloud** or **Community Edition**, and paste the key. For Community Edition, enter its public https address too.
5. Enter the site's domain as it appears in your Plausible site list, such as `example.com`, and check its time zone. It starts as your browser's; pick the one set for the site in Plausible.
6. Click **Connect**.

You can also start from the **Organic traffic** card on the project dashboard: choose **Plausible** and follow the same steps.

A project can connect several analytics providers at once. The active one feeds the dashboard and your agents. Connecting Plausible makes it active, and **Make active** on the Integrations tab switches to another.

OpenSEO stores the key encrypted and only uses it to read reports. The connection uses the key of whoever connected it. If that person leaves the organization, the connection is removed and someone else needs to connect it again. Owners and admins can connect, change and disconnect sites. See [Teams](/docs/teams).

## What counts as organic search

OpenSEO uses Plausible's own **Organic Search** channel: visits from a search engine with no paid click ID or paid UTM medium. Plausible and Google Analytics group traffic differently, so their numbers won't match exactly.

## Plausible data in the app

The **Organic traffic** card on the project dashboard shows Plausible's organic search over the last 28 days: visits, visitors, pageviews and bounce rate, with a visits chart.

## Use your assistant

With [OpenSEO MCP](/docs/mcp) connected, your agent reads Plausible through the same analytics tools it uses for Google Analytics:

- **Organic overview:** visits, visitors, pageviews, bounce rate and visit duration against the period before, with a daily or weekly trend.
- **Organic landing pages:** the pages search visitors land on, with their visitors, visits, bounce rate and visit duration.
- **Traffic acquisition:** visits by channel, by source and UTM medium, or by campaign.
- **Conversions:** your Plausible goals, with visitors, completions and conversion rate, from organic search or every channel. Plausible can't split goals by landing page.
- **Search opportunities:** pages ranking 4th to 20th in Search Console, joined with their organic traffic in Plausible and ranked by how much they're worth improving.

Google Analytics' ecommerce, site search, audience and measurement health reports have no Plausible version.

## If it doesn't connect

- **"Plausible rejected this key for that site"** means the key is wrong or was deleted, it isn't a Stats API key, or the domain doesn't match a site the key's account can read. Plausible answers the same way for each, so check both.
- **"This Plausible plan doesn't include the Stats API"** means the account is on a Plausible Cloud plan without it. The Stats API is part of the Business plan.
- **"OpenSEO can't reach that address"** means the Community Edition address isn't a public https address.
- **"This OpenSEO install can connect Plausible Cloud only"** appears on the Docker edition of OpenSEO, which can't reach a self-hosted Plausible. Connect a Plausible Cloud site instead.

## Self-hosting

On an Every App gateway, the gateway holds one Plausible key for every app, so members only pick the instance and type the site. An owner or admin sets it with `pnpm everyapp secret set PLAUSIBLE_API_KEY PLAUSIBLE_HOST`. `PLAUSIBLE_HOST` is the Community Edition's host, such as `plausible.example.com`, or `plausible.io` for Plausible Cloud.

Other self-hosted OpenSEO installs encrypt saved Plausible keys with `BETTER_AUTH_SECRET`, the same secret that encrypts Google tokens. The Cloudflare password setup creates one for you. Otherwise, set it to a random string of at least 32 characters (for example `openssl rand -hex 32`) and keep it: changing it makes saved keys unreadable, and each project has to connect Plausible again.
