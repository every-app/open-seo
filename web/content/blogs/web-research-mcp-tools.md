---
title: "Web Research in OpenSEO, Powered by Context.dev"
description: "Eleven new MCP tools powered by Context.dev add live web search, scraping, screenshots, site readers, research answers, styleguides, and company and people search."
author: "Carter Smith"
date: "2026-12-08"
ogImage: "/blog/web-research-mcp-tools/openseo-context.png"
---

Your agents connected to OpenSEO now have access to rich data across the entire internet. [OpenSEO MCP](/docs/mcp) has eleven new web research tools: search the web, read pages with SEO tags, screenshots, JSON extraction, or site readers (Reddit, G2, app stores, Google Maps, Yelp, TikTok, and Instagram), map or crawl a site, run sourced research, pull a site's styleguide, and look up news, brands, companies, and people. They sit in the same connector as your rankings and backlink data, and use the same credits.

We built them with [Context.dev](https://www.context.dev), a web data API for AI agents and developers. Context.dev handles browser rendering, scraping, and crawling behind one API, turning live web pages, search results, news, and company data into clean Markdown and structured outputs.

Putting live web data next to your SEO data makes OpenSEO's [reports](/docs/reports) higher quality. Your agent can read the pages it's analyzing and pull current context from across the web, so its recommendations are grounded in what's actually on those sites. If you haven't connected an agent to OpenSEO yet, start with the [agent setup guide](/docs/agent-setup).

## 11 web scraping, search, and research MCP tools

| Tool                     | What it does                                                                                                                                           | Credits                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| `search_web`             | Searches the web and returns excerpts from each result                                                                                                 | 3 per 10 results       |
| `scrape_page`            | Reads a page as Markdown with SEO tags, captures screenshots, extracts JSON, or reads Reddit, G2, app stores, Google Maps, Yelp, TikTok, and Instagram | 2 (6 with JSON)        |
| `map_website`            | Lists a site's URLs with titles, up to 500                                                                                                             | 2                      |
| `crawl_website`          | Reads up to 25 pages of a site in one call                                                                                                             | 12 per 10 pages        |
| `research_web`           | Researches across the web and returns a sourced answer in your chosen JSON shape                                                                       | 12 (fast), 116 (ultra) |
| `search_news`            | Finds news by topic, company, or domain                                                                                                                | 2 per 10 articles      |
| `get_brand_profile`      | Gets a company's description, industry, socials, and logos by domain or name                                                                           | 12                     |
| `get_website_styleguide` | Extracts a site's colors, fonts, spacing, shadows, and component styles                                                                                | 12                     |
| `search_companies`       | Finds companies and lookalikes from a plain-language description                                                                                       | 3 (fast), 12 (ultra)   |
| `search_people`          | Finds people by plain-language query or exact role and company filters                                                                                 | 12 (fast), 58 (ultra)  |
| `enrich_person`          | Looks up one person's profile and work history from a URL, work email, or name                                                                         | 24                     |

1,000 credits is $1 ([pricing](/pricing)). Calls that error, and searches or lookups that find no match, are free. To check a site for SEO issues, use `run_site_audit` instead.

## Example: build a competitor alternatives report with an AI agent

Ask your agent:

```text
I want to rank for "<competitor> alternatives".
Read the top results, pull real complaints from G2 and Reddit, compare current
pricing for the top 5 options, and find editors at sites that link to <competitor>.
Save it as a report styled like my site.
```

It pulls the SERP and backlinks from OpenSEO, reads the top pages, G2 reviews, and Reddit threads with `scrape_page`, compares pricing with `research_web`, finds editors with `search_people`, and grabs your fonts and colors with `get_website_styleguide` before saving the report.

## SEO agent skills that use web research

- [Link Prospecting](/docs/skills/link-prospecting) finds a prospect's contact and write-for-us pages and reads author bylines.
- [Competitor Analysis](/docs/skills/competitor-analysis) reads a competitor's ranking pages and maps what content they publish.
- [SEO Project Setup](/docs/skills/seo-project-setup) researches your positioning from your site, competitors, reviews and forums.
- [SEO Coach](/docs/skills/seo-coach) knows when to reach for each tool.

## Connect OpenSEO MCP or self-host with Context.dev

The tools are live at `https://app.openseo.so/mcp`. New to OpenSEO MCP? Follow the [setup guide](/docs/mcp), then [update your skills](/docs/skills/setup).

Self-hosting? Set `CONTEXT_API_KEY` to a [Context.dev](https://www.context.dev) API key ([self-hosting guide](/docs/self-hosting)).
