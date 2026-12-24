---
title: "AI Overview Clicks in Search Console: What 38 Sites Show and What to Check First"
description: "Search Console now reports clicks from AI Overviews and AI Mode. Data from 38 sites shows where those clicks land, which pages miss out, and a five-step check you can run on your own site."
author: "Jeremy Rivera"
date: "2026-12-04"
---

On December 1, Google added clicks and average CTR to the Generative AI report in Search Console. Until then the report only counted impressions, so you could see that AI Overviews and AI Mode showed your pages, but not whether anyone clicked through. This guide shows you what to look for now that it does, using two sources:

- Search Console data from 38 sites I have access to, covering September 2 to December 1, 2026. They include local service businesses, publishers, ecommerce stores and B2B SaaS companies.
- Advice from four SEOs who started working with the new numbers soon after they appeared: [Jess Joyce](https://x.com/jessjoyce), [Alistair Lattimore](https://x.com/alattimore), [Dan Taylor](https://x.com/TaylorDanRW) and [Mordy Oberstein](https://x.com/MordyOberstein).

On the median site, AI Overview and AI Mode clicks equaled 10.8% of Google Search clicks. Most of the AI impressions landed on blog posts, which convert them to clicks worse than any other page type. The pages that make money got fewer AI impressions and many more clicks per impression.

If you want an agent to run the checks below for you, connect [OpenSEO MCP](/docs/mcp) first.

![Bar chart of AI clicks as a share of Google Search clicks by site type, from 2.7% for agencies and consultants to 23.1% for publishers, against a median of 10.8% across 38 sites](/blog/ai-overview-clicks-search-console/ai-clicks-share-by-site-type.png "AI clicks as a share of Search clicks, by type of site")

## Table of Contents

- [What the Generative AI report shows now](#what-the-generative-ai-report-shows-now)
- [How many clicks come from AI Overviews and AI Mode?](#how-many-clicks-come-from-ai-overviews-and-ai-mode)
- [Which pages get AI impressions and which get the clicks?](#which-pages-get-ai-impressions-and-which-get-the-clicks)
- [Is AI click-through rate higher or lower than regular search?](#is-ai-click-through-rate-higher-or-lower-than-regular-search)
- [Pages with AI impressions and no clicks](#pages-with-ai-impressions-and-no-clicks)
- [How to check your own AI clicks in five steps](#how-to-check-your-own-ai-clicks-in-five-steps)
- [In OpenSEO](#in-openseo)
- [Ask your agent for the AI click ratio](#ask-your-agent-for-the-ai-click-ratio)

## What the Generative AI report shows now

Google's [announcement](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights) added two metrics, clicks and average CTR, to the generative AI reports for Search and Discover. Barry Schwartz [covered the launch on Search Engine Roundtable](https://www.seroundtable.com/google-search-console-generative-ai-data-42650.html) the same day, including Google's statement that it can't show individual queries and still meet its privacy standards. A few things to know before you read the numbers:

- Google reports AI Overviews and AI Mode together under Search results. You can't separate them.
- You can break the data down by page, device and date. You can't see individual queries.
- Google is rolling out query groups in the Insights report instead of queries. Each group shows impressions and an impression share range, meaning how often the AI answers for that group linked to your site. Not every account has it yet.
- The Search Console API returns the same data, by page, device, country and date. It leaves out queries and average position.

In OpenSEO, the AI search toggle in GSC Insights switches the same report between all search and AI search, so you can compare the two without exporting anything.

## How many clicks come from AI Overviews and AI Mode?

For each site I divided AI clicks by the site's Google Search clicks over the same 91 days. The median was 10.8%. The middle half of sites fell between 6.2% and 16.3%, and the full range ran from 1.8% to 35.5%.

Pooled across every site, the AI report counted 87,182 clicks against 808,020 Search clicks, also 10.8%. Two large sites accounted for 62% of those AI clicks. With them removed, the pooled share moved from 10.8% to 10.6%.

The type of site mattered more than its size:

- Publishers and blogs had the highest median at 23.1%, then ecommerce at 19.9%.
- Local service businesses, the biggest group at 15 sites, landed at 13.2%.
- Marketplaces, B2B SaaS and podcast sites sat near the overall median.
- Agencies and consultants were lowest, at 2.7%.

Most of the agency and consultant sites are small, and two of the five earned four AI clicks each in three months, so that median rests on very few clicks.

## Which pages get AI impressions and which get the clicks?

I sorted every page into a type by its URL and pooled the results across 36 sites.

![Two bar charts by page type. Blog posts got 57% of all AI impressions with a 0.7% AI click-through rate. Service and product pages got 15% of impressions with a 3.8% rate. Location pages had a 5.1% rate](/blog/ai-overview-clicks-search-console/ai-impressions-vs-ctr-by-page-type.png "AI impressions and AI click-through rate by page type")

Blog posts collected 57% of all AI impressions and turned 0.7% of them into clicks. Docs and how-to pages did about the same, 9% of impressions at 0.7%. Service and product pages got 15% of impressions and a 3.8% click-through rate, more than five times the blog rate. Home pages converted at 2.9% on 10% of impressions, and location pages at 5.1% on 0.4%.

An informational answer often settles the question inside the AI Overview, so the reader has no reason to click. Someone comparing services or products still needs your page.

Jess Joyce, SEO & AI Search Consultant at [Growth Crew](https://growthcrew.co), recommends starting from that split:

> Open the pages list in the Generative AI report and sort it into two piles: pages that make you money (product, service, pricing, comparison) and everything else (blog, guides, help docs). On a lot of sites, almost all the AI impressions land on the blog. If your product and service pages barely show up, start there. And if you saved a baseline, check whether their total clicks held up

![A quote card reading: If your product and service pages barely show up, start there. Attributed to Jess Joyce, SEO & AI Search Consultant, Growth Crew.](/blog/ai-overview-clicks-search-console/quote-product-pages-first.png "Jess Joyce on where to start")

Dan Taylor of [SALT.agency](https://salt.agency) has been collecting AI click-through rates from SEOs through a survey. In an early look at the study he plans to publish covering 478 sites, he found the same pattern among the best performers:

> Product, Authority (About), and Specialized Utility Pages Drive Peak CTRs:
> 7 of the Top 10 highest-CTR sites overall include Product page or Blog / articles (or both), paired with Home or About (e.g., Home, Product page at 26.20%, About, Blog / articles at 15.30%, and About, Product page at 15.10%).

![A quote card reading: Product, Authority (About), and Specialized Utility Pages Drive Peak CTRs. Attributed to Dan Taylor, SALT.agency.](/blog/ai-overview-clicks-search-console/quote-peak-ctrs.png "Dan Taylor on which pages drive peak AI CTR")

## Is AI click-through rate higher or lower than regular search?

AI click-through rate beat the site's regular Search click-through rate on 26 of the 38 sites. The median AI rate was 1.53%, against 1.15% for regular Search.

[Mordy Oberstein](https://x.com/MordyOberstein) warns that the two rates aren't measured on the same footing:

> Comparing traditional search with AI search is messy. Traditional search racks up impressions from deep in the results, page two, page three and beyond. AI data has nothing like that, so the two need to be normalized somehow.

His workaround is to compare pages instead of rates:

> Another option is to compare at the page level. Start with your top page on each side. If they're different, that's worth digging into. From what I've seen, though, they're usually the same page. That gives you a rough basis for comparison. It's not quite apples to apples, but it's close. Close-ish.

Dan Taylor's survey puts the typical number higher. Of 381 complete responses, the most common AI click-through rate band was 3.16% to 4.74%, and every response but one came in under 15.8%. His respondents are SEOs who chose to share their numbers, while my 38 sites include many small local businesses, so the two samples aren't comparable. If your rate sits under 1%, check how much of your AI exposure is on blog posts before you conclude anything else.

![Histogram of 381 survey responses by Google Search Console AI click-through rate over the past three months. Most responses sit between 0% and 7.9%, the most common band is 3.16% to 4.74%, and all but one response sit under 15.8%, with a single outlier at 25.26% to 26.84%](/blog/ai-overview-clicks-search-console/dan-taylor-ai-ctr-distribution.png "How sites are distributed by AI click-through rate, from Dan Taylor's survey")

Chart: [Dan Taylor](https://x.com/TaylorDanRW), from survey data he shared.

Device makes a big difference. On the median site, mobile AI click-through rate was 2.4 times the desktop rate, and mobile beat desktop on 25 of 27 sites with enough data. Regular Search showed a smaller mobile advantage of 1.9 times. Filter the report by device before you compare yourself with anyone.

The rate is also falling as Google shows more AI answers:

![Line chart, daily averages indexed to September. AI impressions rose 48% by November while AI clicks rose 21%, and AI click-through rate fell from 2.51% to 2.30% to 2.06%](/blog/ai-overview-clicks-search-console/ai-impressions-outgrew-ai-clicks.png "AI impressions outgrew AI clicks from September to November")

From September to November, average daily AI impressions across all 38 sites rose 48% and AI clicks rose 21%. From October to November alone, impressions grew 23% and clicks grew 10%. Report AI clicks and AI impressions as separate lines so a rising impression count doesn't hide a flat click count, the same way you'd [split branded and non-branded traffic](/blogs/branded-vs-non-branded-traffic).

## Pages with AI impressions and no clicks

On the median site, 78% of the pages that appeared in AI answers got zero AI clicks in three months. A few pages took most of the clicks: a single page earned a median 21.5% of each site's AI clicks.

Alistair Lattimore, VP SEO at LendingTree, lists them first among the things he would check:

> Check pages with high impressions and low clicks within the AI search data. It indicates that Google thinks you're relevant, but you're not quite hitting the mark. While we don't have AI search keywords, check the traditional search keyword data for those pages as a proxy. Do fresh user research, keyword research & think about the true user intent of the user - what are you missing that you might consider to be truly 'critical' content?

His second check applies the page-type comparison to your own site:

> Combine the traditional clicks & AI clicks into a spreadsheet and review what the ratio is between them. You'll likely find certain types of content with higher ratios of AI search clicks. Given the prevalence of AI Overviews appearing for over 75% of queries now, I'd recommend you review your forward-looking content roadmap and prioritize any gaps you have in that type of content to maximize your possible exposure/clicks from the AI features in Google.

![A quote card reading: Combine the traditional clicks & AI clicks into a spreadsheet and review what the ratio is between them. Attributed to Alistair Lattimore, VP SEO, LendingTree.](/blog/ai-overview-clicks-search-console/quote-review-the-ratio.png "Alistair Lattimore on the AI click ratio")

Expect your ratios to differ from these medians. On 20 of 26 sites with both kinds of pages, the pages other than the home page earned a higher AI share than the home page did. Find which of your own page types win, then check whether you have enough of them.

## How to check your own AI clicks in five steps

1. Open the Generative AI report in Search Console, set the date range to the last three months, and open the Pages tab. Keep the same dates for every step.
2. Pull regular Search clicks for the same pages and dates. Divide AI clicks by Search clicks for each page. That is your AI click ratio.
3. Sort the pages into Jess Joyce's two piles: pages that make money and everything else. Compare the AI impressions and the AI click ratio for each pile. If almost all your AI impressions sit on blog posts, your product and service pages are the gap.
4. List pages with plenty of AI impressions and zero or near-zero AI clicks. For each, read the regular Search queries for that page, which are the closest stand-in for the AI queries Google won't show. Search Console hides many regular queries too, so pull what it does show with [Search Console keyword research](/library/keyword-research/gsc-programmatic-discovery) and read [the dark query problem](/blogs/dark-queries) for the rest. Ask what a reader who searched those queries still needs after reading the AI answer, and whether your page gives it to them.
5. Filter by device and note mobile and desktop separately. Then save this table. Next month, compare AI clicks and AI impressions as separate lines.

Search Console doesn't show which questions produced the AI answer. To see that side, [Prompt Tracking](/docs/ai-visibility) in OpenSEO can check saved questions in Google AI Overviews and Google AI Mode and record whether each answer mentions or cites your site. Tracking uses credits and shows an estimate before each check.

## In OpenSEO

GSC Insights and [OpenSEO MCP](/docs/mcp) read the same AI search data, with no credits:

- **AI search toggle.** Switch the scope from **All search** to **AI search** in the scope bar or the filter sheet. The choice is saved in the URL, so you can bookmark or share the AI view. It works with Web, Multimodal and Discover, and is turned off for Google News, which has no AI search data.
- **AI downloads.** Exports from the AI search scope are named `search-performance-ai-*` and leave out the Position column, because Google doesn't report position for AI search.
- **MCP.** Your agent sets `scope: "generativeAi"` in `get_search_console_performance` to get AI clicks, impressions and CTR by page, country, device or date, from May 18, 2026.
- **Platform properties.** If you've verified a YouTube, Instagram, TikTok or X property in Search Console, you can connect it to a project just like a website.

## Ask your agent for the AI click ratio

With [OpenSEO MCP](/docs/mcp) connected, your agent can pull both your AI search data and your regular [Search Console data](/google-search-console-mcp) by page, with no credits. Paste this into Claude, ChatGPT or any MCP client:

```text
1. Use OpenSEO to pull my Search Console clicks and impressions
   by page for the last 3 months, once for AI search and once
   for all search.
2. For each page, calculate AI clicks divided by Search clicks,
   and the AI click-through rate.
3. Group pages into money pages (product, service, pricing,
   comparison, location) and everything else (blog, guides, docs).
   Give me each group's share of AI impressions, its AI
   click-through rate and its AI click ratio.
4. List the 10 pages with the most AI impressions and zero or
   near-zero AI clicks. For each, show its top 10 Search queries.
5. Tell me which page type has the highest AI click ratio on my
   site and which money pages barely appear in the AI data.
```

From September to November, AI answers showed these sites more often each month, while clicks grew at less than half that pace. Run this check once a month, and put the work into the pages where an AI answer leaves the reader wanting more. If you don't have OpenSEO set up yet, [see the plans](/pricing) and [connect Search Console](/docs/google-integrations) to your project.
