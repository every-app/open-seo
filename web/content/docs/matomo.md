---
title: "Matomo"
description: "Connect a Matomo site to see your organic search traffic in OpenSEO, and let your agent read it alongside Search Console."
---

If your site runs Matomo, on Matomo Cloud or your own server, connect it to see your organic traffic on the project dashboard and give your agent the same reports. The connection is read-only and uses no credits.

## Connect a site

1. In Matomo, sign in as a user with **view** access to the site, open **Personal**, then **Security**, and create an auth token under **Auth tokens**. A view-only user keeps the token from changing anything.
2. In OpenSEO, open your project's **Project settings** and choose the **Integrations** tab.
3. Under **Analytics**, click **Connect** next to **Matomo**. If another provider is already connected, click **See all providers** first.
4. Enter your Matomo's public https address (such as `https://matomo.example.com`, or `https://yourname.matomo.cloud`), paste the token and click **Find sites**.
5. Choose the site and click **Connect**.

Connecting Matomo makes it the project's active analytics provider. Days run in the time zone Matomo keeps for the site.

OpenSEO stores the token encrypted and only uses it to read reports. Owners and admins can connect, change and disconnect sites. See [Teams](/docs/teams).

## What counts as organic search

OpenSEO uses Matomo's own **Search Engines** channel: visits whose referrer Matomo recognizes as a search engine. Visits tagged with a campaign count as Campaigns instead. Matomo and Google Analytics group traffic differently, so their numbers won't match exactly.

The overview and its trend read Matomo's channel report, which every Matomo archives. The organic landing pages and organic goals read the `referrerType==search` segment. If your Matomo archives reports with cron only (browser-triggered archiving off), add that segment in Matomo, set it to be processed in the background for all websites, and archive past dates with `./console core:invalidate-report-data --segment="referrerType==search"`. Until then those reports come back empty and say why.

## Use your assistant

With [OpenSEO MCP](/docs/mcp) connected, your agent reads Matomo through the same analytics tools it uses for Google Analytics:

- **Organic overview:** visits, actions, bounce rate, visit length and converted visits against the period before, with a daily or weekly trend.
- **Organic landing pages:** the pages search visitors land on, with visits, actions, bounce rate and visit length.
- **Traffic acquisition:** visits by channel, by referrer, or by campaign.
- **Conversions:** your Matomo goals, from organic search or every channel. Goals by landing page aren't available yet.
- **Search opportunities:** pages ranking 4th to 20th in Search Console, joined with their organic visits in Matomo and ranked on bounce rate.

## If it doesn't connect

- **"Matomo rejected this token"** means the token is wrong or was deleted. Create a new one.
- **"This token can't view any Matomo sites"** means the token's user has no view access. Give it access in Matomo.
- **"OpenSEO can't reach that address"** means the address isn't a public https address.
- **"This OpenSEO install can't reach that Matomo"** appears on the Docker edition, which reaches self-hosted analytics only through addresses its operator allows. Set `MATOMO_HOST` to your Matomo's address (comma-separate several) and restart OpenSEO. Matomo Cloud works without it.

## Self-hosting

Self-hosted OpenSEO encrypts saved Matomo tokens with `BETTER_AUTH_SECRET`. Matomo isn't available through an Every App gateway.
