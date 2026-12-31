---
title: "AI Visibility"
description: "Research prompts, compare AI answers, and track brand mentions and citations."
---

AI Visibility helps you choose questions to track and see whether AI answers mention your brand, cite your website, or include competitors.

## Set up your project

Add your website, then complete the setup shown on the AI visibility pages. Research fills missing project context and generates keywords; existing context and competitors are preserved. Generating keywords does not automatically run paid prompt research for each one.

## Research, explore, and track

Under **Research**, open **AI Visibility**. It opens **Prompt Tracking** on your first visit. After that, the sidebar remembers the last tab you chose for this project in this browser.

- **Prompt Research:** generate questions for your topic and check which sites ChatGPT cites in its answers. Results cover US English and include only answers with sources. Generated questions do not measure demand. The Relevant keywords list is yours to change: select **Edit** to add, reword, or remove keywords. Topics you track stay on the list.
- **Prompt Explorer:** try one prompt in ChatGPT, or add Claude, Gemini, and Perplexity to compare answers and available citations. These are API model answers and can differ from consumer-site answers collected by tracking.
- **Prompt Tracking:** save exact questions under topics, select engines and a market, then run a check or enable daily, weekly, or monthly tracking. Editing a question's wording starts a new question, so earlier answers keep the wording they were collected for. ChatGPT and Gemini are selected by default; Google AI Overviews, Google AI Mode, Claude, and Perplexity are also supported. Enabling tracking starts an initial check. A project can track up to 1,000 questions, or 300 while Claude or Perplexity is on, in up to 30 topics. Archived questions don't count.
- **Competitors and Citations:** open these tabs in Prompt Tracking to review saved brand mentions, competitor appearances, and cited pages. Competitors come from shared Project context. By default, your brand counts as mentioned when its name or domain appears in an answer, and as cited when the answer links to your site. A Google AI Mode answer is saved with its product cards, so the product name and store on a card count too, and a site it links to in its text counts as cited. The name comes from **Brand name** in project context, or from the project name when that's blank, so you can name a project anything. A project still named "Default" goes by its domain, so `acme.com` and "Acme" both count. A new brand name applies from the next check. A failed check is not evidence that your brand was absent.

## Control which brand mentions count

If your brand is Acme, a reference to North Acme can count toward your score. To exclude that name, open **Settings** in your project, select **Context**, and turn on **Use regex for brand mentions** under **Brand name**.

1. Enter `(?<!North\s+)\bAcme\b` to match Acme unless North comes right before it. An answer that names both companies still counts for Acme.
2. Choose **Add pattern** for each other spelling or alias you want to count. For example, `\bacme\.com\b` includes the domain when it appears in the text.
3. Select **Save changes**. The next check uses your patterns. Earlier results keep their original scores and highlights.

These patterns replace automatic name and domain matching. Any one can match. Matching ignores case by default. Enter up to 10 RE2 patterns of 200 characters each, without surrounding slashes. You can use lookbehind without capturing groups. Lookahead and backreferences are unsupported. Citations still count when an answer links to your domain.

RE2 word boundaries (`\b`) only recognize ASCII letters, digits, and underscores. For a name like Café or École, enter the name directly. To exclude North Café, use `(?<!North\s+)Café`.

To restore automatic matching, turn off the switch and save. This clears the patterns.

To remove a competitor that serves a different market, go to **Competitors** in **Context**. The tracking country controls where answers are collected. Companies mentioned in those answers can be based anywhere.

## Exclude prompts from metrics

Turn on **Exclude from metrics** when adding prompts to apply it to the whole batch. For one saved prompt, open its row menu and choose **Exclude from metrics** or **Include in metrics**. Changes apply from the next check. Earlier scores stay the same.

Excluded prompts still run and cost the same. Use **Excluded** in the Prompts tab to review their answers, mentions and sources. They appear in full answer exports and shared prompt tables, but don't count toward visibility scores, competitor rankings, topic totals or top cited pages. The usual rules for branded prompts still apply.

## Export tracking results

In **Prompt Tracking**, choose **7 days**, **28 days** (default), or **90 days** above the chart. Select **Export** next to the period and choose a table. Download it as CSV, open it in Excel, or copy it to Google Sheets.

- **Visibility over time** follows the chart. For each day with a finished check, it uses the check with the most answers to non-branded prompts. The latest check wins a tie.
- **Share of voice** shows each tracked domain's share of brand mentions across all finished checks in the period. It excludes prompts that name your brand. The dashboard's share of voice uses the latest run with at least one prompt included in metrics.
- **Top cited pages** ranks up to 100 URLs by the number of answers that cite them, including answers to branded prompts. Multiple links to the same URL in one answer count once.

For the full answers from the latest run, use **Export** on the **Prompts** tab and choose CSV or JSON. Reviewing and exporting saved results uses no credits.

## Credits and cost

Prompt research costs about $0.25 in credits per keyword. Explorer charges actual usage for uncached answers. Tracking shows a cost estimate before you run or schedule a check. A check uses credits when the provider charges for a search, even if the answer never arrives. Checking for a late answer uses no additional credits.

One question on one engine is one answer, so 25 questions on four engines make 100. **Run now** checks with up to 100 answers cost more per answer than scheduled checks. Larger ones cost the same as scheduled checks. The same goes for the first check that starts when you enable tracking. Claude and Perplexity answers cost the same in every check.

On hosted OpenSEO, a check with up to 60 answers usually finishes in a few minutes, and one with up to 600 in up to 40 minutes. The largest can take up to 4 hours. Checks stop when your credits run out.

Tracking collects ChatGPT and Gemini answers from their consumer sites. Claude and Perplexity have no consumer-site collection, so every check, scheduled or Run now, asks their model API at live API pricing, which costs more per answer.

On hosted OpenSEO, Prompt Research and Prompt Explorer require the paid plan; prompt tracking only needs credits. Setup research uses available credits and is billed after completion.

Self-hosted users pay providers directly: set `DATAFORSEO_API_KEY` for research and answer collection, and `OPENROUTER_API_KEY` for setup research, Prompt Research, and generated prompt suggestions. See the [self-hosting guides](/docs/self-hosting).

## Use your assistant

Connect [OpenSEO MCP](/docs/mcp) to research prompts, configure tracking and read saved results from your assistant. For a one-off answer, ask the assistant to use `explore_prompt`; it defaults to ChatGPT.

Use [AI Prompt Research](/docs/skills/ai-prompt-research) to find questions before tracking, or [AI Visibility Audit](/docs/skills/ai-visibility-audit) to investigate improvements using answers and cited pages.
