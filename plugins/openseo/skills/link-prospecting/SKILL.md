---
name: link-prospecting
description: Find link prospects, discover contact paths, and draft outreach from SERPs and backlink signals.
---

# OpenSEO Link Prospecting

## Goal

Find realistic pages, sites, and authors that might reference the user's page, product, study, guide, or tool. Use OpenSEO for prospect discovery, then its web research tools (`search_web`, `scrape_page`, `map_website`) for contact discovery.

## Required inputs

- `projectId`
- User domain or target URL
- Linkable asset, page, product, study, tool, or topic
- Optional competitors
- Optional market/location/language

## Project context

The project-context tools are free and shared with the app and other agents.

1. Call `get_project_context` first and ground the outreach in it — positioning supplies the claim that makes a link worth giving, and the saved competitors are the backlink profiles to mine. It also lists the recent reports, so skip `list_reports`.
2. This skill needs `positioning` and competitors. If either is empty, run a minimal inline setup: ask the user why someone would cite them and who they compete with, or infer from the site and `find_serp_competitors` and confirm, write it back with `update_project_context`, then continue the prospecting. Never front-load the full interview; suggest `seo-project-setup` at the end for the rest.
3. Before spending credits, check the research log. If the same research ran within the last 30 days, reuse that result and say so instead of re-buying it.
4. On finish, write back what is durable — the linkable asset via `addKeyPages`, any competitor whose backlink profile proved useful via `addCompetitors` — and append a research log entry: `{ updates: [{ appendResearchLog: { summary: "Link prospecting: <asset/target page>. Verdict: <conclusion>" } }] }`.

## Deliver as a report

Deliver through the `seo-report` skill, saving with `skill: "link-prospecting"`. If that skill is not available, say so and stop before writing HTML.

## OpenSEO MCP tools

- `get_serp_results`: find ranking articles, listicles, resource pages, comparisons, and topical publishers.
- `get_backlinks_overview`: inspect competitor domain or page backlink/referring-domain patterns.
- `get_domain_overview`: qualify important prospect domains.
- `get_ranked_keywords`: understand what a prospect or competitor ranks for when topical fit matters.
- `search_local_businesses` and `get_local_serp_results`: use for local SEO link prospecting when nearby businesses, local competitors, or Maps/category signals can reveal partnership targets.
- `research_keywords`: expand prospecting queries.

## Contact discovery tools

After OpenSEO identifies good prospects, find public contact paths with OpenSEO's web research tools:

- `map_website` with `search` set to "contact, about, team, write for us" lists the prospect site's likely contact pages in one call.
- `scrape_page` reads one of those pages, or the prospect page's author byline, as Markdown with its schema types. Pass `query` ("author, contact email, editor") to get only the relevant excerpts.
- `search_web` finds an author's public profile and contact pages.

Each page read costs about 2 credits, so read only the pages likely to hold a contact.

Look for:

- Author byline pages
- Contact pages
- Editorial guidelines
- About/team pages
- LinkedIn, X, Bluesky, or other professional profiles
- Newsletter or publication masthead pages
- Public email addresses in page HTML or visible page text
- Structured data such as `Person`, `Organization`, `sameAs`, or `email`

Only record contact details that were actually found. Include the source URL for any email, profile, or contact form.

## Prospecting query patterns

Build queries from the asset/topic:

- `<topic> resources`
- `best <category> tools`
- `<competitor> alternatives`
- `<topic> statistics`
- `<topic> guide`
- `<topic> examples`
- `<topic> templates`
- `<topic> software`
- `<topic> for <audience>`

Use `get_serp_results` in batches for the most relevant patterns. Send at most 10 queries per call.

## Workflow

1. Clarify the linkable asset and the reason someone would reference it.
2. Build 5-10 prospecting queries by default.
3. Call `get_serp_results` for those queries.
4. If competitors are provided, call `get_backlinks_overview` for the strongest competitor domains or pages first. Continue without backlink evidence if it is unavailable.
5. For local SEO, use `search_local_businesses` and `get_local_serp_results` around priority locations to identify nearby competitors, categories, and local SERP evidence before searching for local chambers, associations, campus resources, community pages, and directories.
6. Filter prospects:
   - Keep topical relevance and editorial pages.
   - Prioritize articles, directories, resource pages, comparisons, statistics pages, templates, and curated lists.
   - Deprioritize homepages, login pages, thin affiliate pages, spam, unrelated forums, and direct competitors unless a comparison angle is valid.
7. For each good prospect, define the outreach angle:
   - Broken/missing resource
   - Better current data
   - Useful tool/template
   - Alternative or comparison inclusion
   - Expert quote or supporting reference
8. For the strongest prospects, visit or search the prospect site to find the best contact path.
9. Draft outreach messages. If contact details were found, include the source. If not, list the next best contact-discovery path.

## Output format

Title: "Link prospecting" and the linkable asset, such as "Link prospecting: invoice template library".

If a report template applies (see the report format), its sections and tone replace this list.

Use the report shape from `get_report_format`: the verdict, "What to do", the moves, then the data. For link prospecting:

1. **Verdict**: say who to contact first and what to offer them. Put the number of prospects in the plan or facts.
2. **The moves**: one per outreach angle, in sending order, three at most: resource or list inclusion, an article update, a comparison mention.
   - **Facts**: how many prospects fit the angle, and how many have a contact path.
   - **Do this**: who to write to first, each prospect nested with its page and contact path, then the exact ask.
   - **Why**: the evidence that these pages link to things like this.
3. **Outreach drafts**: the message text for each angle, under an `h3` naming it. One line above them: personalize the first sentence for each page before sending.
4. **Prospects**: one table: Prospect page | Site | Angle | Contact path | Priority. The first batch to send are the `pick` rows. A direct competitor or a likely paid placement says so in its Priority cell.
5. **How this report was made**: opens with the skill link line from the report format, pointing at `https://openseo.so/docs/skills/link-prospecting` ("OpenSEO Link Prospecting skill"), then which tools returned prospects, which came from `search_web` or `scrape_page`, and which page found each contact detail. Contact paths not found go under Not established.

## Guardrails

- Do not invent email addresses, social handles, or contact names.
- Do not invent where a contact detail came from. Cite the page `scrape_page` read or the result `search_web` returned for each one.
- If contact details are not available after a reasonable search, recommend specific discovery steps such as checking the author page, contact page, LinkedIn, X, or a reputable contact-enrichment tool.
- Avoid spammy mass outreach. Personalize by page and reason.
- Flag prospects that are direct competitors or likely paid placements.
