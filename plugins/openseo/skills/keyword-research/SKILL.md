---
name: keyword-research
description: "Discover keyword opportunities, evaluate metrics and SERPs, and save/tag promising terms."
---

# OpenSEO Keyword Research

## Goal

Turn seed topics into a prioritized keyword opportunity set using OpenSEO MCP data. The output should help the user decide what to target, what to save, and what to research next.

## Required inputs

- `projectId`
- One or more seed topics, products, pages, competitors, or audience problems
- Optional market/location/language

If `projectId` is missing, use `list_projects` with the site's `domain` first. If the target market/location/language is unclear and would materially affect keyword metrics, ask the user; otherwise use the MCP tool defaults.

## Project context

The project-context tools are free and shared with the app and other agents.

1. Call `get_project_context` first and ground the research in it — the business, the goal, the markets, and the competitors and key pages already saved. It also says whether Search Console is connected, and the recent reports, so skip `list_reports` and `list_search_console_sites`.
2. This skill needs `business_overview` and `current_goal`. If either is empty, run a minimal inline setup: ask the user, or infer from the site and confirm, just enough to fill them, write them back with `update_project_context`, then continue the research. Never front-load the full interview; suggest `seo-project-setup` at the end for the rest.
3. Before spending credits, check the research log. If the same research ran within the last 30 days, reuse that result and say so instead of re-buying it.
4. On finish, write back what is durable — a sharpened `business_overview` or `current_goal`, competitors that kept appearing in the SERPs via `addCompetitors`, pages the keywords should land on via `addKeyPages` — and append a research log entry: `{ updates: [{ appendResearchLog: { summary: "Keyword research: <seeds/market>. Verdict: <conclusion>" } }] }`.

## Deliver as a report

Deliver through the `seo-report` skill, saving with `skill: "keyword-research"`. If that skill is not available, say so and stop before writing HTML.

## OpenSEO MCP tools

- `research_keywords`: primary discovery tool. Use 1-5 seeds per call and prefer 150 results unless the user asks for exhaustive research. For demand in one city, county, or region, call `search_serp_locations` and pass the returned `locationName` on the seed: volume, CPC, and competition become local; keyword ideas, KD, and intent stay national.
- `get_keyword_metrics`: hydrate up to 700 known keywords with volume, keyword difficulty (KD), search intent, CPC, and monthly trends in one call. Use it to score candidate or known terms — including the Search Console striking-distance queries from step 1.
- `get_ranked_keywords`: pull exact ranking keyword rows when a target domain or page is part of the research brief.
- `get_search_console_performance`: when `get_project_context` says Search Console is connected, start from the project's real first-party demand — queries already earning impressions and near-ranking ("striking distance") terms. Pass `minPosition: 5, maxPosition: 20, minImpressions: 50` so the server filters the striking-distance rows for you (Google sorts by clicks and can't filter by position itself). Then hydrate those striking-distance queries with `get_keyword_metrics` to attach difficulty and intent.
- `get_bing_search_performance`: when Bing Webmaster Tools is connected, run the same striking-distance filter on Bing (`minPosition: 5, maxPosition: 20, minImpressions: 50`). Rows come from OpenSEO's stored Bing history in weekly buckets. A query near page one on both engines is a stronger candidate than one near it on either. Free.
- `get_serp_results`: inspect SERPs for the top candidate terms, especially when intent is ambiguous. Pass the same `locationName` for the SERP in one city, county, or region.
- `search_local_businesses`, `get_local_serp_results`, and `get_google_business_questions`: use for local SEO topics when a business/location radius matters.
- `list_saved_keywords`: avoid duplicating already-saved work or use existing tags as context.
- `save_keywords`: save selected keywords only after explicit user confirmation.

## Workflow

1. Normalize seeds into a small set of distinct research angles. If Search Console is connected for the project, first pull `get_search_console_performance` with `minPosition: 5, maxPosition: 20, minImpressions: 50` (default lookback), and hydrate those queries with `get_keyword_metrics` to attach KD and intent. If Bing Webmaster Tools is connected, add Bing's striking-distance queries from `get_bing_search_performance` to the same list. That ranked, hydrated list is your fastest opportunity set — work it before broad discovery.
2. If the request is local SEO, identify the business, location/coordinates or service area, and local categories. Research local volume for that city or county with `research_keywords` and `locationName`. Use `search_local_businesses` and `get_local_serp_results` for the most important location/keyword set instead of relying only on national keyword/SERP data.
3. Call `research_keywords` for exploratory seeds. Use bulk calls when possible.
4. Use `get_keyword_metrics` to hydrate a fixed keyword list — or the striking-distance queries from step 1 — with volume, KD, and intent before prioritizing.
5. Use `get_ranked_keywords` when the user provides a domain/page and wants opportunities based on current rankings, near-misses, or competitor-owned terms.
6. Remove irrelevant, duplicate, branded-only, and off-intent terms.
7. Prioritize by practical opportunity, not volume alone:
   - Strong match to the user's product/page/topic
   - Clear search intent
   - Reasonable difficulty
   - Useful volume/CPC signal
   - SERP where the user can plausibly compete
   - For local SEO, local-pack/Maps visibility and proximity fit
8. Use `get_serp_results` for high-potential or ambiguous keywords when SERP intent would change the recommendation; keep the default check small. Call `get_report_format` in the same turn.
9. Present a shortlist and a longer opportunity table.
10. Ask before saving keywords. When saving, suggest concise tags such as `topic:<topic>`, `intent:<intent>`, or `page:<slug>`.

## Output format

Title: "Keyword research" and the topic researched, such as "Keyword research: self-hosted apps". Research across the whole site with no narrower topic is just "Keyword research".

If a report template applies (see the report format), its sections and tone replace this list.

Use the report shape from `get_report_format`: the verdict, "What to do", the moves, then the data. For keyword research:

1. **Verdict**: the best theme and why the site can win it now, with its demand.
2. **The moves**: one per page to create or rework, three at most, ordered by fit and winnability, not volume. A move covers every keyword one page should target, never one keyword.
   - **Facts**: the page's estimated monthly demand with close variants counted once, the lead keyword's KD (keyword difficulty, 0 to 100), and where the site ranks today if it does.
   - **Do this**: the page to create or rework (its URL or a proposed slug), a draft title built on the lead keyword, and the secondary keywords nested as the sections to cover.
   - **Why**: the SERP or metric evidence. Who holds page one, with what kind of page, and why this site can compete.
   - No table. The page's other keywords are rows in the keyword list.
3. **The keyword list**: one table of every keyword worth keeping, grouped by the page each belongs to: Keyword | Est. searches a month | KD | Page. The lead keywords are the `pick` rows. Leave CPC out unless it decided something. Open with one line saying how to use it: the marked rows are the plan, the rest are for the same pages or for later. Add a bar chart only when it compares demand between the pages.
4. **Left out**: only when the reader would expect a term that is missing. One line, then a closed `<details>` holding one table: Keyword | Why not.
5. **How this report was made**: opens with the skill link line from the report format, pointing at `https://openseo.so/docs/skills/keyword-research` ("OpenSEO Keyword Research skill"), then which tools returned what. Metrics OpenSEO did not return and close-variant volumes that are one bucket go under Not established.

Ask whether to save the chosen keywords, or to run keyword clustering on the list, in chat after the link. The report does not carry questions.

## Guardrails

- Do not invent metrics. If OpenSEO does not return a value, write `unknown`.
- Do not call `save_keywords` without explicit confirmation.
- Prefer business-fit and intent-fit over chasing the largest volume term.
