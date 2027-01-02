---
title: "Simple Analytics"
description: "Connect a website to estimate search referrals, compare landing pages and read events in OpenSEO."
---

## Connect a website

1. In **Project settings**, open **Integrations** and find **Analytics**. Choose **Simple Analytics**.
2. Enter the site domain and click **Request approval**. This works on the Free plan.
3. Follow **Approve in Simple Analytics**, check the code, select the team and choose how long access lasts. Review the permissions before approving. The grant applies to the team and may include write permissions. OpenSEO only requests reports.
4. Return to OpenSEO and click **Finish connection** within ten minutes. Repeat the approval when access expires.

If your plan includes the Stats API, you can instead select **Use a Stats API key** and paste a [key](https://docs.simpleanalytics.com/api/authenticate).

OpenSEO checks that it can read pages, encrypts the token or key and uses the website's time zone. The newly connected website becomes the project's active analytics source. You can switch providers or disconnect the website in the same settings.

This integration works on Docker and installations that store project keys. It is unavailable behind the Every App gateway.

## Reading the reports

Dashboard approval uses the [Tools API](https://docs.simpleanalytics.com/api/tools). Search estimates exclude detected ad clicks, though some paid visits may go unrecognized.

The [Stats API](https://docs.simpleanalytics.com/api/stats) reports referrers. OpenSEO estimates search traffic from Google, Bing and DuckDuckGo referrals. This can include paid clicks and misses other engines and visits with no referrer. The dashboard compares visits and pageviews with the previous period.

- **Organic landing pages** uses pages with a search referrer as an estimate of entry pages. Search opportunities use visits to rank matched pages.
- **Traffic acquisition** groups recorded referrers into search and other referrals. Direct traffic is excluded. Ask for campaigns to see UTM campaigns. The API cannot pair sources with media.
- **Conversions** counts recorded events, including events that may have no business value. Ask for all traffic to include events without a search referrer. Events cannot be split by landing page.

The Tools API returns up to 100 entries and the Stats API up to 1,000 entries per breakdown for each query. Reports warn when they reach that limit.
