---
title: "Simple Analytics"
description: "Connect a website to estimate search referrals, compare landing pages and read events in OpenSEO."
---

## Connect a website

1. Create an [API key in Simple Analytics](https://docs.simpleanalytics.com/api/authenticate) with access to the website.
2. Open **Project settings** in OpenSEO, then **Integrations** and **Analytics**. If another provider is connected, expand the list of providers.
3. Choose **Simple Analytics**, enter the domain as it appears in Simple Analytics (for example, `example.com`), paste the key and click **Connect**.

OpenSEO checks that it can read pages, saves the key encrypted and uses the website's time zone. The newly connected website becomes the project's active analytics source. You can switch providers or disconnect the website in the same settings.

This integration works on Docker and installations that store project keys. It is unavailable behind the Every App gateway.

## Reading the reports

The [Stats API](https://docs.simpleanalytics.com/api/stats) reports referrers. OpenSEO estimates search traffic from Google, Bing and DuckDuckGo referrals. This can include paid clicks and misses other engines and visits with no referrer. The dashboard compares visits and pageviews with the previous period.

- **Organic landing pages** uses pages with a search referrer as an estimate of entry pages. Search opportunities use visits to rank matched pages.
- **Traffic acquisition** groups recorded referrers into search and other referrals. Direct traffic is excluded. Ask for campaigns to see UTM campaigns. The API cannot pair sources with media.
- **Conversions** counts recorded events, including events that may have no business value. Ask for all traffic to include events without a search referrer. Events cannot be split by landing page.

Simple Analytics returns up to 1,000 entries per breakdown for each query. Reports warn when they reach that limit.
