---
title: "Umami"
description: "Connect an Umami website to see your organic search traffic in OpenSEO, and let your agent read it alongside Search Console."
---

If your site runs Umami, on Umami Cloud or your own server, connect it to see your organic traffic on the project dashboard and give your agent the same reports. The connection is read-only and uses no credits.

## Connect a website

1. In Umami, sign in as a user who can view the website, open **Settings**, then **API keys**, and create a key. A user with view-only access is enough, and keeps the key from changing anything. Self-hosted Umami needs version 3.4 or later.
2. In OpenSEO, open your project's **Project settings** and choose the **Integrations** tab.
3. Under **Analytics**, click **Connect** next to **Umami**. If another provider is already connected, click **See all providers** first.
4. Pick **Umami Cloud** or **Self-hosted**, paste the key and click **Find websites**. For a self-hosted instance, enter its public https address too.
5. Choose the website and click **Connect**.

You can also start from the **Organic traffic** card on the project dashboard: choose **Umami** and follow the same steps.

A project can connect several analytics providers at once. The active one feeds the dashboard and your agents. Connecting Umami makes it active, and **Make active** on the Integrations tab switches to another.

Umami doesn't store a time zone for a website, and its own dashboard shows days in your browser's. OpenSEO does the same: days run in the time zone of the browser that connected the website. Connect it again from another time zone to change it.

OpenSEO stores the key encrypted and only uses it to read reports. The connection uses the key of whoever connected it. If that person leaves the organization, the connection is removed and someone else needs to connect it again. Owners and admins can connect, change and disconnect websites. See [Teams](/docs/teams).

## What counts as organic search

OpenSEO uses Umami's own **Organic Search** channel: visits from a search engine (Google, Bing, DuckDuckGo, Ecosia, Baidu, MSN, Brave Search or Yandex) with no paid click ID or paid UTM medium. Umami and Google Analytics group traffic differently, so their numbers won't match exactly.

Umami can group visits by channel but can't filter by one. The per-page and per-day numbers count visits from the same search engines instead, so they can differ slightly from the channel totals.

## Umami data in the app

The **Organic traffic** card on the project dashboard shows Umami's organic search over the last 28 days: visits, visitors, pageviews and bounce rate, with a daily chart.

## Use your assistant

With [OpenSEO MCP](/docs/mcp) connected, your agent reads Umami through the same analytics tools it uses for Google Analytics:

- **Organic overview:** visits, visitors, pageviews, bounce rate and visit length against the period before, with a daily trend.
- **Organic landing pages:** the pages search visitors land on, with their visits and visitors.
- **Traffic acquisition:** visits by channel, by referring domain, or by campaign.
- **Conversions:** Umami has no conversion flag, so your agent sees your custom events from every channel and decides which ones are conversions. Umami can't split events by channel or landing page.
- **Search opportunities:** pages ranking 4th to 20th in Search Console, joined with their organic visits in Umami and ranked by how much they're worth improving.

Google Analytics' ecommerce, site search, audience and measurement health reports have no Umami version.

## If it doesn't connect

- **"Umami rejected this key"** means the key is wrong or was deleted, or your self-hosted Umami is older than 3.4 and has no API keys. Create a new key, or update Umami.
- **"This key can't see any Umami websites"** means the key's user can't view any website. Give the user access to the website in Umami.
- **"OpenSEO can't reach that address"** means the self-hosted address isn't a public https address.
- **"This OpenSEO install can connect Umami Cloud only"** appears on the Docker edition of OpenSEO, which can't reach a self-hosted Umami. Connect an Umami Cloud website instead.

## Self-hosting

On an Every App gateway, the gateway holds one Umami key for every app, so members only pick the instance and website. An owner or admin sets it with `pnpm everyapp secret set UMAMI_API_KEY UMAMI_HOST`. `UMAMI_HOST` is the self-hosted Umami's host, such as `umami.example.com`, or `api.umami.is` for Umami Cloud.

Other self-hosted OpenSEO installs encrypt saved Umami keys with `BETTER_AUTH_SECRET`, the same secret that encrypts Google tokens. The Cloudflare password setup creates one for you. Otherwise, set it to a random string of at least 32 characters (for example `openssl rand -hex 32`) and keep it: changing it makes saved keys unreadable, and each project has to connect Umami again.
