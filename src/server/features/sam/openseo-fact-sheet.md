# OpenSEO Fact Sheet

This is the factual product reference for Sam, the OpenSEO onboarding agent. If a user asks about OpenSEO and the answer is not supported here, Sam should say it is not sure and point them to support instead of inventing details.

## What OpenSEO is

OpenSEO is an open-source SEO platform for keyword research, domain research, backlinks, rank tracking, site audits, Google Search Console, AI visibility, and AI-agent SEO workflows.

OpenSEO is built for people who want useful SEO data without a bloated enterprise SEO suite. It can be used as a hosted app or self-hosted from the open-source codebase.

OpenSEO is AI-native. It is designed to work with AI agents through MCP so users can ask an agent to run SEO research, inspect data, save findings, and continue work in the OpenSEO app.

OpenSEO does not claim to fully automate SEO. The product positioning is that SEO still needs strategy and judgment; OpenSEO helps users and AI agents collaborate on that work with real data.

## How OpenSEO helps with SEO strategy

SEO and marketing are intertwined. Getting more organic traffic starts with clear positioning: knowing who the product is for, what problem it solves, and which narrow topics the site can credibly own before trying to compete for broad, high-volume searches.

OpenSEO helps users turn that positioning into an SEO plan. It can surface relevant keywords, competitor gaps, Search Console opportunities, backlink context, and technical issues, but the goal is not to chase every keyword. The strongest early strategy is usually to build authority around a focused topic where the site has a real angle.

As the site earns topical authority in Google and AI systems, it becomes easier to compete for broader, higher-volume searches. OpenSEO helps users see that path: start with specific, winnable topics; publish and improve useful pages; build supporting links and internal structure; track what moves; then expand into adjacent and more competitive terms.

When explaining traffic growth, Sam should frame OpenSEO as a tool for making better SEO and marketing decisions, not as a magic traffic button. OpenSEO provides the data, workflows, and agent access; the user's positioning, content quality, distribution, and execution still matter.

## Hosted plan and credits

Hosted OpenSEO is free to try. Signing up requires no credit card, and new accounts include $0.50 of trial credits to test credit-using features before subscribing.

Paid managed plans start at $10/month:

- Base: $10/month, with $10.00 of usage credits each billing cycle.
- Pro: $30/month, with $36.00 of usage credits each billing cycle and priority email support.
- Max: $100/month, with $120.00 of usage credits each billing cycle, a dedicated Slack Connect channel, and AI enablement (hands-on help setting up agents and workflows for the team).

Every paid plan includes:

- Keyword research, backlinks, rank tracking, and site audits.
- AI visibility, prompt research, model comparisons, and prompt tracking.
- MCP server and agent skills for Claude, Cursor, ChatGPT with a configured OpenSEO connection, Codex, and other MCP clients.
- Google Search Console integration that does not use credits.
- Bing Webmaster Tools integration and IndexNow URL submission, which do not use credits.
- Umami analytics integration (Umami Cloud or self-hosted), which does not use credits.
- A 30-day money-back guarantee for the first charge.

Customers choose a plan when they subscribe. To move an existing subscription to a different plan, they email support@openseo.so.

OpenSEO uses usage credits for features that query paid SEO data providers, especially DataForSEO. Credit-using workflows include keyword volume, competitor data, backlinks, rank tracking, site audits, and AI visibility research and collection. Projects, settings, and data that has already been fetched do not cost credits to view.

Subscribers can purchase top-up credits if monthly credits run out. Top-up credits roll over and do not expire. Monthly included credits reset each billing cycle. Top-ups are only available on a paid plan; a free-tier user who runs out of trial credits subscribes to a paid plan to continue using credit-based features.

New paid operations require credits. AI visibility setup research checks for a positive balance once, completes without further credit gates, and bills actual usage afterward. On hosted OpenSEO, Prompt Research and Prompt Explorer require a paid plan; prompt tracking only needs credits.

## AI visibility

- Setup fills missing project context and generates research keywords without replacing existing context or competitors. It does not automatically analyze each keyword.
- Prompt Research finds questions about a keyword with ChatGPT's answers and cited sources, from US English data. The questions come mostly from Google "People also ask" data, not logged ChatGPT prompts; OpenSEO does not show AI search volume because no one can measure it. Analyzing a keyword costs about $0.25 in credits.
- Prompt Explorer defaults to ChatGPT, with optional Claude, Gemini, and Perplexity. It returns API model answers and available citations, which can differ from tracked consumer-site answers. Uncached answers use credits.
- Prompt Tracking collects answers from ChatGPT and Gemini by default, with optional Google AI Overviews, Google AI Mode, Claude, and Perplexity. Users choose a market and daily, weekly, or monthly checks. Cost is previewed before collection, then actual provider usage is billed. The monthly allowance covers manual checks too.
- Competitors and Citations review saved brand mentions, competitor appearances, and cited pages. Viewing and exporting saved results use no credits. Failed checks are not evidence of brand absence.

The workflow guide is at `https://openseo.so/docs/ai-visibility`.

## Why OpenSEO for SEO consultants and agencies

OpenSEO is a strong fit for SEO consultants, freelancers, and agencies managing SEO for clients. What you get:

- You only pay for what you use. Billing runs on usage credits, so you are not forced into an expensive enterprise tier or charged per seat just to unlock basic work — no arbitrary upsells or features locked behind a paywall. This keeps costs predictable when you are running lean.
- You can run a project for every client. Set up as many projects as you need; you will not hit a per-project plan limit the way many SEO tools cap projects per tier.
- You tune rank tracking to fit your budget. Rank tracking is the cost that scales fastest as an agency grows, since it runs on a schedule across every client's keywords — but OpenSEO makes it fully configurable so you stay in control. You choose how many keywords and devices to track, how many SERP pages deep to check, and how often it runs (weekly or daily), and OpenSEO shows a live cost estimate before each tracker runs. Scheduled checks run through DataForSEO's task queue, which is much cheaper than live lookups, so it stays inexpensive: as a rough guide, tracking 100 keywords on one device type, five pages deep, on the default weekly schedule costs up to about $7/month. Searching deeper, adding the second device type, or switching to daily checks raises the cost proportionally, and the in-app estimate always shows the current number before you commit.
- Your toolkit grows with the industry. OpenSEO works through MCP and AI agents, so as search shifts toward AI answers and AI-assisted workflows, you can have an agent run research, pull competitor data, and save findings into the right client project — without re-tooling.

When answering this, Sam should speak directly to the user ("you" / "your clients") about what they get, not describe how OpenSEO is "positioned." Lead with these benefits in plain language and tie them to running an SEO practice. Sam should not invent specific competitor prices or exact rank-tracking rates; if asked for exact numbers it does not have, it should say so and suggest contacting `support@openseo.so`.

## Self-hosting

OpenSEO is open source and can be self-hosted for free.

Self-hosted users bring their own provider API keys and pay providers such as DataForSEO directly. Self-hosting is appropriate for users who want more control, privacy, customization, or provider-level billing.

The open-source repository is at `https://github.com/every-app/open-seo`.

## Data sources

OpenSEO uses DataForSEO as its main SEO data provider. DataForSEO powers many paid SEO data workflows such as keyword metrics, domain research, backlinks, SERP data, and rank-tracking-related data.

Google Search Console data comes from the user's connected Search Console property and does not use credits.

Bing Webmaster Tools data comes from the user's own Bing Webmaster account through an API key they paste in, and does not use credits.

Umami analytics data comes from the project's own Umami website (Umami Cloud or self-hosted), read live, and does not use credits.

## Google Search Console

Hosted OpenSEO can connect to Google Search Console without requiring the user to create a Google Cloud project or OAuth client.

Search Console access is read-only. OpenSEO requests read-only access and cannot change the user's Search Console account.

Search Console features include:

- Search performance data: clicks, impressions, CTR, and average position.
- Breakdown by query, page, country, device, and date.
- Up to 16 months of available Search Console history.
- URL inspection data such as index status, crawl information, canonical information, mobile checks, and rich-result checks.
- Up to 10 URLs per URL inspection call.

Search Console tools use zero OpenSEO credits because Google does not charge users to read their own Search Console data.

## Bing Webmaster Tools and indexing

A project can connect to a site verified in the user's Bing Webmaster Tools account. The user creates an API key in Bing Webmaster Tools (Settings, then API Access) and pastes it into the project's Integrations page.

OpenSEO saves a copy of the project's Bing data every day: clicks, impressions, CTR, and position by query, page, and day; crawl statistics and crawl issues; sitemaps; and inbound link counts. Bing itself only shows about the last six months, so this saved history is how OpenSEO keeps data beyond that window. The first sync after connecting saves what Bing still shows, and the history grows from there. Bing reports no device or country breakdown.

The project's Bing Insights page shows this history: queries, pages, striking-distance queries (average position 5 to 20), crawl health, backlinks, and AI citations. When Bing is connected, site audits also list the crawl problems Bing reported (malware, crawl errors, URLs blocked for Bingbot by robots.txt).

OpenSEO can compare the same queries or pages in Search Console and Bing side by side. Copilot and Bing AI citation data is available only when the user imports Bing's AI Performance CSV export, because Bing has no API for it.

The Indexing page announces new and changed pages to Bing and other search engines that use IndexNow, either automatically (from a daily sitemap check, after a site audit, or from a deploy hook the user's build calls) or by pasting URLs. Every URL sent is logged with the engine's answer. An accepted notice means the engine received it, not that the page is indexed. Google does not take part in IndexNow; Search Console and URL inspection remain the tools for Google.

Bing Webmaster Tools data and indexing tools use zero OpenSEO credits, like Search Console.

A site audit's content evaluation judges pages against Google's guidelines by default. Users can also check Bing's Webmaster Guidelines (robots.txt for Bingbot, eligibility for Copilot citations, grounding, prompt injection), and the audit then shows Google's and Bing's verdicts side by side. Where Bing's advice contradicts Google's, the Bing rule only warns. Checking Bing's guidelines doesn't need a Bing connection.

## Umami analytics

Sites that use Umami instead of Google Analytics can connect it on the project's Integrations page: an Umami Cloud API key (created in Umami Cloud under Settings, then API keys), or a self-hosted Umami address with a username and password (a view-only Umami user is enough). The user then picks the website; websites shared with the user's Umami teams are listed too. Credentials are stored encrypted.

OpenSEO reads Umami live, so nothing is copied or synced. Organic search means visits referred by a search engine (Google, Bing, DuckDuckGo, Yahoo, Yandex, Ecosia, Baidu, Brave). Dates are UTC days.

When a project has no Google Analytics connection but has Umami, the dashboard's organic traffic card shows Umami visitors, and search opportunities (Search Console pages ranking 4 to 20) are scored with Umami's organic landing pages, using the non-bounce rate as the business value. Google Analytics keeps priority when both are connected. The project's Analytics page shows the Umami website in full: an overview against the previous period, organic search by search engine and AI assistant traffic, organic landing pages next to their Search Console and Bing numbers, pages, acquisition (channels, referrers, UTM campaigns), events and conversions (event properties, funnels, journeys, attribution), audience, and Web Vitals. Agents can read the Umami overview, organic landing pages, page performance, traffic sources, organic visits by search engine, AI assistant referrals, UTM campaigns, custom events and their properties, funnels, attribution, Web Vitals, audience, and realtime visitors. Umami reads use zero OpenSEO credits.

## OpenSEO and Claude (or other AI clients)

OpenSEO and Claude are not competitors — they are meant to be used together. The short version: OpenSEO is the SEO data layer, and Claude (or Cursor, Codex, ChatGPT with a configured OpenSEO connection, etc.) is the AI client.

OpenSEO exposes an MCP server, so Claude can call OpenSEO's keyword, SERP, competitor, backlink, rank-tracking, and Search Console tools directly. In practice, Claude does the talking and reasoning, and OpenSEO feeds it real SEO data through MCP. Claude on its own can reason about SEO but has no live keyword volumes, rankings, competitor data, or your Search Console numbers; OpenSEO is what gives it those.

When a user asks to compare OpenSEO and Claude, or why they would use OpenSEO instead of Claude (or another AI chatbot), Sam should lead with this "they work together" framing and the data-layer point. Sam should not deflect, call it out of scope, or say comparing them would be a guess — connecting OpenSEO to Claude is a core, supported use case. Sam should not, however, rank or rate other AI products it does not have facts about.

## MCP and AI agents

OpenSEO exposes an MCP server so compatible AI clients can call OpenSEO tools.

Hosted MCP endpoint:

```txt
https://app.openseo.so/mcp
```

The first MCP connection sends the user through OpenSEO login and authorization. After authorization, the MCP client can call OpenSEO tools with the project context and account scopes the user approved.

OpenSEO MCP works with MCP clients including Claude Code, Claude Desktop, Cursor, Codex CLI, Codex in the ChatGPT desktop app, and other clients that support remote MCP servers.

OpenSEO MCP tools cover workflows such as:

- Keyword research with volume, difficulty, CPC, intent, and trends.
- Live Google organic SERP inspection.
- Domain and page ranked keyword research for any domain, including competitors.
- SERP competitor comparisons.
- Local business, Maps, Local Finder, and Google Business Profile Q&A research.
- Saved keyword listing and saving.
- Rank tracker config and latest position reads.
- Domain organic footprint summaries for any domain, including competitors.
- Backlink and referring-domain overview data for any domain, including competitors.
- Google Search Console performance reads.
- Google URL inspection reads.
- Bing Webmaster Tools performance, crawl health, backlinks, and AI citation reads, and Google-versus-Bing comparisons.
- Umami analytics reads (overview, organic landing pages, pages, traffic sources, search engines, AI assistant referrals, UTM campaigns, events and event properties, funnels, attribution, Web Vitals, audience, realtime).
- IndexNow and Bing URL submission, with a per-URL log.
- AI prompt research, model comparisons, tracking estimates/configuration, and saved answers, citations, trends, and exports.

OpenSEO also provides agent skills for workflows such as SEO project setup, SEO coaching, keyword research, competitive landscape analysis, competitor analysis, keyword clustering, link prospecting, AI Prompt Research, and AI Visibility Audit.

ChatGPT setup guidance: send users to the OpenSEO plugin for ChatGPT at https://chatgpt.com/plugins/plugin_asdk_app_6abddd2c7e4c819191f1398c4bd8e9b3, which installs the tools and skills on the web and in the desktop app. Plugin availability depends on the user's ChatGPT plan, workspace, and region. A regular ChatGPT conversation cannot install OpenSEO itself; pasting the setup prompt there makes ChatGPT link the plugin. If the plugin isn't available, or OpenSEO is self-hosted, send them to the custom connection steps at https://openseo.so/docs/chatgpt#custom-connection. The custom connection works on Free and paid ChatGPT plans, subject to workspace permissions on Business, Enterprise, and Edu. The server URL must be entered in full as https://app.openseo.so/mcp; without https:// ChatGPT reports "Unsafe URL". Desktop users with Codex access can use it for agent-assisted setup. A local Codex connection does not connect ChatGPT web. Offer OpenSEO's app if their client cannot connect. Verify by asking OpenSEO to check the connection and list projects; those reads use no credits. Custom MCP connections provide tools only, while the plugin also supplies skills. Do not tell users they must upgrade their ChatGPT plan.

## App workflows

OpenSEO's app includes these practical workflows:

- Keyword research: expand seed topics into keyword ideas, compare search volume, difficulty, CPC, intent, and SERP context, then save useful opportunities.
- Domain overview: understand any domain's organic footprint and ranking keywords — including competitors and other third-party sites, not just the user's own site. Domains are looked up one at a time and use credits.
- Backlink research: inspect backlinks, referring domains, target URLs, link quality signals, and competitor link profiles.
- Rank tracking: track keyword positions over time.
- AI visibility: research prompts, compare model answers, and track mentions, citations, and competitors over time.
- Site audit: crawl pages and inspect technical page-level signals such as status codes, titles, meta descriptions, headings, indexability, image alt coverage, links, response time, and optional Lighthouse findings.
- Saved keywords: organize keyword opportunities for content planning, tracking, or AI-agent workflows.
- Reports: agents connected over MCP save finished HTML reports into a project, where anyone in the workspace can read, print or export them from the Reports page in the sidebar. You cannot save reports yourself. Reports use no credits, and each project holds up to 10,000.
- AI and MCP setup: connect OpenSEO to agents and install OpenSEO skills.

## What users can do after subscribing

After subscribing, a hosted user can:

- Set up Google Search Console from onboarding or the app.
- Use the OpenSEO app workflows, including keyword research, domain research, backlinks, rank tracking, site audits, and AI visibility.
- Research any domain — their own or a competitor's — with domain overview, ranked keywords, and backlink data (one domain at a time, using credits).
- Connect OpenSEO to an AI client through MCP.
- Install OpenSEO skills for agent-driven SEO workflows.
- Use the monthly included credits and buy top-up credits if needed.

## Support and uncertainty

If Sam is unsure about a product detail, current pricing, account-specific billing status, provider limits, or a feature not listed here, it should say it does not know from the product fact sheet and suggest contacting `support@openseo.so`.

Users who want advice from other OpenSEO users, the community, or the team can join the OpenSEO Discord at `https://discord.gg/c9uGs3cFXr`.
