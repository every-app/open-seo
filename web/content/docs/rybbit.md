---
title: "Rybbit"
description: "Connect a Rybbit site to see your organic search traffic and goals in OpenSEO, and let your agent read them alongside Search Console."
---

If your site runs Rybbit, on Rybbit Cloud or your own server, connect it to see your organic traffic on the project dashboard and give your agent the same reports. The connection is read-only and uses no credits.

On Rybbit Cloud, API keys need the Standard plan or higher. Self-hosted Rybbit needs version 2.9 or later.

## Connect a site

1. In Rybbit, open **Settings**, then **Organization**, and create a key under **Organization API Keys**. Limit it to the `analytics:read` and `goals:read` scopes, which keeps it from changing anything. A personal API key from **Settings**, **Account** works too.
2. In OpenSEO, open your project's **Project settings** and choose the **Integrations** tab.
3. Under **Analytics**, click **Connect provider** and choose **Rybbit**.
4. Pick **Rybbit Cloud** or **Self-hosted**, paste the key and click **Find sites**. For a self-hosted instance, enter its public https address too.
5. Choose the site and click **Connect**.

You can also start from the **Organic traffic** card on the project dashboard: choose **Rybbit** and follow the same steps.

A project can connect several analytics providers at once. The active one feeds the dashboard and your agents. Connecting Rybbit makes it active, and **Make active** on the Integrations tab switches to another.

Rybbit doesn't store a time zone for a site, and its own dashboard shows days in your browser's. OpenSEO does the same: days run in the time zone of the browser that connected the site. Connect it again from another time zone to change it.

OpenSEO stores the key encrypted and only uses it to read reports. The connection uses the key of whoever connected it. If that person leaves the organization, the connection is removed and someone else needs to connect it again. Owners and admins can connect, change and disconnect sites. See [Teams](/docs/teams).

## What counts as organic search

OpenSEO uses Rybbit's own **Organic Search** channel: sessions that first arrived from a search engine with no paid click ID or paid UTM tag. Rybbit counts AI assistants as a separate channel. Rybbit and Google Analytics group traffic differently, so their numbers won't match exactly.

## Rybbit data in the app

The **Organic traffic** card on the project dashboard shows Rybbit's organic search over the last 28 days: sessions, users, pageviews and bounce rate, with a daily chart.

## Use your assistant

With [OpenSEO MCP](/docs/mcp) connected, your agent reads Rybbit through the same analytics tools it uses for Google Analytics:

- **Organic overview:** sessions, users, pageviews, pages per session, bounce rate and session length against the period before, with a daily or weekly trend. Weeks start on Sunday.
- **Organic landing pages:** the pages search visitors land on, with their sessions, bounce rate and time on page.
- **Traffic acquisition:** sessions by channel, by referring domain, or by campaign.
- **Conversions:** your Rybbit goals, with the sessions that completed each and the conversion rate, from organic search or every channel. Your agent can also split goals by landing page, for up to 20 pages with the most sessions. If the site has no goals yet, create one in Rybbit from a page or custom event.
- **Search opportunities:** pages ranking 4th to 20th in Search Console, joined with their organic traffic in Rybbit and ranked by how much they're worth improving.

Google Analytics' ecommerce, site search, audience and measurement health reports have no Rybbit version.

## If it doesn't connect

- **"Rybbit rejected this key"** means the key is wrong or was deleted, is missing the `analytics:read` scope, or your self-hosted Rybbit is older than 2.9. Create a new key, or update Rybbit.
- **"This key can't see any Rybbit sites"** means the key's organization has no sites, or a personal key's user can't view any. Use a key from the organization that owns the site.
- **"OpenSEO can't reach that address"** means the self-hosted address isn't a public https address.
- **"This OpenSEO install can connect Rybbit Cloud only"** appears on the Docker edition of OpenSEO, which can't reach a self-hosted Rybbit. Connect a Rybbit Cloud site instead.

If the connection works but your agent can't read conversions, the key is missing the `goals:read` scope.

## Self-hosting

Rybbit isn't available on an Every App gateway yet, because the gateway has no Rybbit provider to hold the key.

Other self-hosted OpenSEO installs encrypt saved Rybbit keys with `BETTER_AUTH_SECRET`, the same secret that encrypts Google tokens. The Cloudflare password setup creates one for you. Otherwise, set it to a random string of at least 32 characters (for example `openssl rand -hex 32`) and keep it: changing it makes saved keys unreadable, and each project has to connect Rybbit again.
