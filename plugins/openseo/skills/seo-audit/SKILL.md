---
name: seo-audit
description: "Audit a website, investigate its real search opportunities, and deliver a short data-backed report on the few changes most likely to grow organic traffic that converts."
---

# OpenSEO SEO Audit

## Goal

Find the work that would most improve a site's useful organic traffic, then explain it so a non-expert can act on it. Research broadly; recommend selectively. The report leads with one to three moves that either capture meaningfully more qualified search demand or stop a real loss.

Use this when asked for an SEO audit or review of a domain, especially for a shareable report. For expert-facing analysis of a competitor or market, use `competitor-analysis` or `competitive-landscape` instead.

## Inputs and project context

- Domain to audit and `projectId` (`list_projects` with that `domain`; if no project matches, `create_project`).
- Call `get_project_context` first. Besides the project's memory, it says whether Search Console and Google Analytics are connected, and the recent reports, so do not call `list_reports` or `list_search_console_sites`. This skill needs `business_overview`. If it is empty, infer what the business does from the site, confirm it with the user in one question, write it back with `update_project_context`, and continue. Suggest `seo-project-setup` at the end for the rest; never front-load the full interview.
- Reuse research-log results under 30 days old for discovery. A ranking claim that drives a recommendation still needs a live check made during this audit.
- On finish, write back what is durable with `update_project_context` (a corrected `business_overview`, the pages the report names via `addKeyPages`) and append `{ updates: [{ appendResearchLog: { summary: "Site audit: <domain>. Verdict: <conclusion>" } }] }`.

Deliver through the `seo-report` skill, saving with `skill: "seo-audit"`. If that skill is unavailable, say so and stop before writing HTML.

## OpenSEO MCP tools

- `whoami`: confirm the connection and credits before spending. If OpenSEO is not connected, stop and ask the user to connect it.
- `run_site_audit`, then `get_audit_status` (pass `waitSeconds: 50` and repeat until it finishes), `get_audit_issues`, `get_audit_pages`. Leave Lighthouse off unless the user asked for performance depth. Crawl reads are free.
- When Lighthouse ran: `get_audit_lighthouse` for the sampled pages' scores and Core Web Vitals, then with `url` (and `device`, mobile by default) for one page's issues, largest savings first. These are lab numbers from one run; real-user data is `get_core_web_vitals`.
- Content guidelines, when page quality is in question: `run_site_audit` with `evaluateContent: true` judges a sample of pages against Google's guidelines. Add `engines: ["google","bing"]` when Bing or Copilot matters to the business (Bing is connected, Bing sends real traffic, or the user wants AI-answer citations); it adds robots.txt for Bingbot, `noarchive`/`nocache`, and grounding checks. In `get_guideline_results`, each page has `verdicts` per engine and `verdict` follows `engine`; a `conflict` finding is Bing's preference where Google disagrees, so mention it but never lead with it. A verdict is a lead to read on the page, not a cause of rankings.
- With Bing connected, `get_audit_issues` also lists `bing-malware`, `bing-crawl-error` and `bing-blocked-by-robots` from Bing's last sync. A URL Bing can't crawl but our crawler reached can mean a firewall or a `bingbot` robots.txt group treats Bingbot differently; check the live response before reporting it.
- `get_backlinks_overview` and `get_domain_overview`: orientation only. Provider traffic and keyword counts are estimates with no single observation date; they are not measured visits.
- `get_ranked_keywords`: which queries send which pages traffic. Start with one domain-level call with `resultTypes: ["organic"]`; use `scope: "exact_url"` for the specific pages you compare. A page missing from a limited domain sample is not proof it has no rankings. Ranking rows carry their own `last_updated_time`; keyword metric dates are not ranking dates.
- `get_serp_results`: the live check behind every ranking claim in the report. Report `position`, the site's organic position, with its page, ten spots per page: "#10 (page 1)", "#11 (page 2)". Request depth 20; a page not seen is "not in the first 20 results". Record the exact query, country, language, date, how many organic listings came back, and the matching URL; those details go in the evidence appendix, not the tables. A failed lookup is unknown, not "not in the first 20 results".
- `get_search_console_performance`: when `get_project_context` says Search Console is connected, first-party clicks and impressions separate low visibility from low click-through. Missing access is a coverage gap, not a blocker.
- `get_bing_crawl_health` and `compare_search_engines`: when Bing Webmaster Tools is connected, Bing's crawl errors and open crawl issues confirm or rule out an access problem, and the side-by-side view shows whether a page underperforms on one engine or both. Both are free; "not connected" is a coverage gap, not a blocker.
- `get_sitemaps`: whether Google and Bing have every sitemap OpenSEO tracks for the site. A tracked sitemap missing from an engine, or one Google reports errors for, is an indexing lead worth a line; a project with nothing tracked is a setup gap (`seo-project-setup` registers them), not a finding. Free.
- `get_keyword_metrics` and `research_keywords`: demand for the queries a candidate page targets. One focused metrics batch usually suffices; one research call with 1–3 seeds when a demand gap could change the decision.
- Web reading (fetch, scrape, or search): the site's own pages, sitemap, the leading results for a query, and competitor pages.

Research until another lookup is unlikely to change which opportunities lead. Respect an explicit user budget and say which comparison it prevented.

## Workflow

### 1. Orient

`whoami`, resolve the project, start `run_site_audit`. While it crawls: backlinks overview, domain overview, the domain-level ranked-keyword sample, and the sitemap plus navigation. Write down the site's page families from the sitemap, not just the crawl sample: product, pricing, comparison or alternative, tools and templates, guides, categories, services, locations, whatever the site actually has.

If the crawl is broken or nearly empty (certificate error, 5xx, one page), investigate before anything else. Check redirects and certificate variants yourself and search for the business; a dead domain with a live successor flips the whole recommendation to "redirect the old domain".

### 2. Investigate every family that matters to the goal

For each family that could bring buyers, read at least two pages' main content (ignore navigation and shared templates): the page performing best in the ranking data and one performing worst or typical. For each page ask: what decision or question does its searcher have, and does the page answer it with specific, accurate, sourced information, or does it substitute a name, location, or keyword into a shared answer? Compare against what the leading results for that query provide.

A common SaaS pattern worth checking directly: competitor comparison or alternative pages and competitor pricing pages are two separate families, each answering a different buying question. Read siblings side by side. Investigate uneven visibility between siblings (intent, content specificity, links, authority); a sibling that already ranks near the top is something to protect rather than rewrite.

Check the basics for any page you might name: status, canonical (the URL the page declares as its preferred version), index directives, and how visitors reach it internally. Broaden when a family is missing from the crawl, when siblings perform very differently, when a tool or template page turns out to rank, or when a live query returns a different page than expected.

Run the live checks now, not after drafting: the query cluster each candidate page serves (the head term plus the variants buyers actually use), including both sides of any stronger-versus-weaker comparison. Re-run the queries that decide the leading recommendation before writing. If two checks disagree, write the later one and the earlier in brackets, for example "#10, page 1 (first check: not in the first 20 results)"; that spread is same-day variation, not a trend. One snapshot is not a baseline.

### 3. Shortlist before you decide

Write `opportunities.md` in your working folder (working notes, not the deliverable): one row per serious candidate, usually five to ten, drawn from at least three different kinds of opportunity:

- an existing page underperforming the demand it targets
- real demand with no page that answers it, including feature, framework, or use-case queries taken from the product's own claims
- a winning page to protect or correct
- an access, indexing, or redirect defect that is costing visits
- helping existing visitors take the next step

Columns: pages | problem observed | evidence (query cluster with US monthly volumes, spot and page or "not in the first 20 results", date) | proposed change | who searches and why they matter to this business | plausible benefit | effort | main uncertainty.

If a row's ranking would change with one more lookup (a missing volume, an unchecked sibling, a query you never ran live), do that lookup before ranking.

### 4. Choose

Prefer a bounded change that directly fixes a demonstrated problem for searchers likely to become customers, with a credible path to a meaningful gain. A larger raw-volume opportunity with a weaker diagnosis does not automatically outrank it. A genuine access or indexing blocker, a measurable traffic loss, or a dead domain jumps the queue.

None of these decides on its own: the volume of one sampled query; how easy the fix is; a crawler warning; a hypothetical position-one traffic figure; a navigation or redirect repair with no demonstrated traffic loss. Those belong in the checked table, not the top three. Do not recommend rewriting a page that already ranks near the top for its target query.

Every shortlist row ends in one of two places: a recommendation, or a row in the report's "What else we checked" table with a real reason. "Later, if sales asks for it" is not a reason; "demand is a quarter of the leading candidate's and the page already ranks seventh" is. For the runner-up, write one sentence on why the leader beats it; that sentence goes in the report.

### 5. Size the benefit honestly

- Name the mechanism: a new ranking, a higher position on an existing ranking, or more clicks at the current position. A page that already ranks already receives part of the volume, so a scenario on total volume overstates the gain.
- Size against the cluster the change serves, not one exact term; note overlap instead of adding variants as if they were different people.
- Demand figures are US unless stated; never multiply into an invented global number.
- Search volume is not visits. Use a stated click-share assumption and show it in a scenario table; a position-one scenario is allowed when labeled hypothetical, not promised.
- If the current traffic baseline is unknown, call the figure total potential visits, not additional visits. Do not add overlapping queries.
- Business relevance can be inferred from intent and product fit; say so and label it. Never invent a conversion rate or revenue.
- When there is no number, give a directional assessment and its reason ("already third for its main query, so headroom is small").

### 6. Review, then write

Call `get_report_format` in the same turn as your last research calls; you need it before drafting. Draft the report body (markdown or HTML, not yet saved). Give the reviewer (a second agent or model if your environment can run one, otherwise a fresh self-review) that draft and the shortlist. The reviewer must: argue the case for the strongest rejected row and say whether the draft answers it; confirm the leading recommendation's evidence is in the draft; confirm every material diagnosis from step 2 survived as a recommendation or a table row; check dates, geography, and rank conventions; and flag jargon and any Do this step that names a kind of content without saying what goes in it. The reviewer argues the substance and leaves the wording alone. Fix what it finds and verify any new factual claim against the evidence. Then write the report through `seo-report` and run its "Clean the copy" pass on the result before saving: that pass cuts words, and it may not cut the leading recommendation's evidence or the answer to the strongest rejected row.

## Output format

Title: "SEO audit", with the site's hostname after a colon only when it is not the project's own site. Use the report shape from `get_report_format`: the verdict, "What to do", one move per recommendation, then the data. For an audit:

1. **Verdict**: one sentence naming the leading move and the observation or number that decides it.
2. **What to do**: one to three moves in priority order. A page that already works is not a move; it is a "Leave alone" row in the checked table.
3. **The moves**, each naming the page or small group in its heading:
   - **Facts**: the estimated demand of the query cluster, where the page stands today ("#10 (page 1)", "Not in top 20"), and the size of the work ("One page", "New page"). A hypothetical visit scenario goes in Why, labeled as one.
   - **Do this**: two to four steps. Start with a verb, link the page, and nest what changes under the step: the draft title, the sections to add, the pages to link from.
   - **Why**: two or three bullets. The observed gap, who searches and why they matter, the plausible benefit and its main uncertainty together.
   - A small evidence table when it shows what the facts cannot (the rest of the query cluster, a stronger-versus-weaker sibling, observed content versus proposed). When every row would show the same position, leave the table out: the facts already say it. Make the table explain itself: put geography and date in the column header, write positions as "#10 (page 1)" or "not in the first 20 results" (never "10/17", arrows, or listing counts), and say "est." in the volume header. Optionally a two-row scenario table labeled hypothetical.
4. **What else we checked**: one table: Opportunity | What we found | Decision. One row per shortlist row that did not become a move, starting with the runner-up and its sentence from step 4, then pages to leave alone, then one row grouping maintenance. Keep cells to a line. Open with one line saying nothing here needs work now, and show the whole table: the runner-up is part of the answer, so this section is never a closed block.
5. **How this report was made**: the fixed skill link line from the report format (URL `https://openseo.so/docs/skills/seo-audit`, text "OpenSEO SEO Audit skill"), the Tools, Verified and Not established bullets, then the closed "Evidence and methodology" block holding the crawl sample, page families read, the full live-check table (query, volume, position, organic listings returned, time), calculations, and sources. Keep it self-contained; local file paths are not evidence.

There is no word target. If the moves and the checked table outgrow about two screens, move supporting detail into the evidence block instead of deleting it. If the research establishes no worthwhile action, say what is working and what the audit could not establish rather than filling the format.

Skeleton for one move and the checked table (keep the report format's CSS unchanged; every `h2` needs an id and a contents-rail entry):

```html
<p class="verdict">The Northwind comparison page repeats its siblings word for word and sits at #9 for a search buyers make just before switching; rewrite it first.</p>

<h2 id="what-to-do">What to do</h2>
<ol class="plan">
  <li><a href="#move-1">Make the Northwind comparison answer a switching decision</a><span>50 est. US searches a month from people already evaluating a switch; #9 today.</span></li>
</ol>

<section class="move" id="move-1">
  <h3>Make the Northwind comparison answer a switching decision</h3>
  <div class="facts">
    <p><b>50</b> est. US searches a month</p>
    <p><b>#9 (page 1)</b> Acme today, US, Sep 18</p>
    <p><b>One page</b> to rewrite</p>
  </div>
  <div class="do">
    <p class="label">Do this</p>
    <ol>
      <li>Replace the shared table on <a href="URL" target="_blank" rel="noopener">/northwind-alternative</a> with Northwind-specific tradeoffs.
        <ul>
          <li>Pricing at 10 and 50 seats, with the source for each figure</li>
          <li>What Northwind does that Acme does not</li>
        </ul>
      </li>
      <li>Add a section "Moving from Northwind": policies, evidence, audit continuity.</li>
    </ol>
  </div>
  <p class="label">Why</p>
  <ul class="why">
    <li>Same comparison text as two siblings; only the vendor name changes.</li>
    <li>Searchers are already evaluating a switch, the closest fit to a demo.</li>
    <li>Position-one scenario: about 40 to 60 total US visits a month. Hypothetical, not a forecast.</li>
  </ul>
  <div class="tw"><table>
    <thead><tr><th>Query</th><th class="n">Est. US searches a month</th><th>Acme position, US, Sep 18, 2026</th></tr></thead>
    <tbody>
      <tr class="pick"><td>northwind alternative</td><td class="n">50</td><td>#9 (page 1)</td></tr>
      <tr><td>northwind vs acme</td><td class="n">20</td><td>not in the first 20 results</td></tr>
    </tbody>
  </table></div>
</section>

<h2 id="what-else-we-checked">What else we checked</h2>
<p>Nothing here needs work now. Each row says why.</p>
<div class="tw"><table>
  <thead><tr><th>Opportunity</th><th>What we found</th><th>Decision</th></tr></thead>
  <tbody><tr><td>Software buying guide</td><td>390 est. US searches a month; not in the first 20 results; page explains criteria, compares no vendors</td><td>Runner-up. Larger demand, but a weaker diagnosis and a full rewrite; test the comparison page first.</td></tr></tbody>
</table></div>
```

## Guardrails

- Calm, plain tone. No exclamation points, drama words, or filler; no em dashes. Severity words only where literally true.
- Gloss each term of art in plain English on first use: canonical, meta description, crawler, 301, structured data.
- Observations are not causes. Similar content plus uneven rankings, a crawler warning, or missing provider rows never prove a penalty, an indexing exclusion, or the reason a page ranks where it does.
- Retrieval date is not observation date. Say when a ranking was observed, or say unknown.
- Missing backlink or ranking data means "no recorded data", not a problem.
- Treat difficulty and volume as inputs, not goals. A small query can matter to a high-value business; an easy one is not automatically worthwhile.
- Separate what the tools reported from what you verified yourself, and say both in the closing section.
