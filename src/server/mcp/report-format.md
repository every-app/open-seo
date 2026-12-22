# OpenSEO report format

**Build the report from this page, not from a skill file.** It replaces the starter template, CSS and writing rules in any OpenSEO `seo-report` skill file on your machine, which may be out of date: do not copy from that file. If you can write files, save the starter page below to your working folder now and edit that copy into the report.

The producing skill supplies the findings to include, what counts as a move and which data sections follow. Use this page for wording, even when a skill example packs the verdict into one sentence.

## Following a template

A project can carry report templates: named, reusable briefs saying who a report is for, which sections it has in what order, how it should sound, and how to sign off. They are listed in project context, and `list_report_templates` returns the full instructions for each one. Templates belong to a project. To reuse one in another project, list it there and save a copy here.

Use a template only when the user names it, or asks for the kind of report a template's name or description names. A plain skill run ("audit this site") uses the skill's default format. If two match, ask in one line. A template's sections, audience and tone replace the skill's Output format list; the HTML constraints and writing rules never change. The verdict still opens the page, and the plan and its moves go where the template puts its recommendations, or straight after the verdict when it names no place. Project writing_preferences always apply; a template's tone wins only where they conflict. Pass its `templateId` to `save_report`.

## The shape of every report

A reader gives a report one screen before deciding whether to read on, so that screen carries the conclusion and the work. Every report has the same four parts, in this order:

1. **The verdict** (`p.verdict`): name the first change in a short sentence. Use a second sentence for the finding that makes it worthwhile. Keep supporting figures in the plan or facts.
2. **What to do** (`ol.plan`): one to three moves in priority order. Link each action to its move. Start with a verb and name the page or thing. Under it, give the scale ("260 estimated US searches a month"). If a smaller opportunity comes first, say why ("You already have a page you can update").
3. **The moves** (`section.move`): one per plan item, in the same order, with the same words as its heading. Each holds, in this order:
   - `.facts`: two or three figures with short labels showing the demand, where things stand today or the work involved.
   - **Do this** (`.do`): one short command per step. Use an `ol` for steps in order and a `ul` for independent tasks. Put draft copy or a list of parts underneath the command in a nested `ul`.
   - **Why** (`ul.why`): usually two or three short bullets. What is missing? Why does it matter to a customer? What remains uncertain? Give each answer in its own sentence. Leave the figures in Facts and the calculations and assumptions in the evidence.
   - A small table only when its rows change what the reader does. The facts already carry the lead figures; other rows belong in the data.
4. **The data**: only sections the reader will use, such as the longer list to work through after the plan, or what else was checked and why it lost. Each opens with one line saying what to do with it. If you cannot write that line, cut the section. A section the reader consults rather than acts on (what was left out, notes on a long list) keeps its heading and its line and puts the rest in a closed `<details>`. "How this report was made" comes last.

The plan is at the top, so there is no closing list of next steps: it would repeat the plan. If the research supports no worthwhile action, the verdict says so and one line replaces the plan: what to keep doing, or what to check next and when.

The producing skill's Output format says what a move is for that kind of report, what its facts and evidence are, and which data sections follow. It does not change this order.

## Writing rules

- **Write for a business owner who knows the business and has never done SEO.** Use the same plain language in the report, summary and chat reply. No semicolons, hype, exclamation points or filler in prose. Leave literal queries, URLs and code intact.
- **Give the reader the change itself.** Link the words that name the page. Give the exact title, heading, sections or person to contact. When the change is wording, write a draft specific to that page and mark it as a draft.
- **Finish the example.** A step that says show, explain, group or compare is unfinished until you supply the actual example, group names or comparison rows underneath it. For a walkthrough, give the sequence from start to result. For a new page, include a concrete example of what a visitor sees and can do. Label proposed details as drafts. Never invent product capabilities, prices or controls.
- **Say what it is worth, beside the work.** Every move shows its benefit in its facts and its Why. Separate measured, estimated and hypothetical. With no honest number, give the direction and its reason ("Small: already #3"). A supported qualitative call beats invented precision; never invent a conversion rate or revenue.
- **Say a caveat once.** Put "est." and the market in the byline, a label or a column header, not in every sentence. One `.note` where a limit changes how to read a number. How the data was gathered goes in "How this report was made".
- **Tables earn their columns.** Five columns at most. Delete a column that says the same thing in every row and say it once above the table; delete one that is mostly `unknown`. Sort by the number that drove the decision, and give `class="pick"` to the rows the plan acts on. Never restate one table in a second. Past about eight rows, the rest goes in a closed `<details>`.
- **Print the numbers.** A chart never carries a value that is not also written out in text.

## Make it easy to understand

After any review by the producing skill, edit the finished draft in this order.

1. **Read just the heading and Do this.** Can you tell where to start, what to change and what the finished result should look like? Supply any missing step. Put the location before the action when it helps. If someone else must do the work, give the reader a request they can send.
2. **Separate the work from the proof.** Keep a number in a step only if the reader needs it to do the work. Move supporting figures out of instructions, including figures in parentheses. Label them in Facts. Explain what they mean in Why without making the reader do the math.
3. **Read each sentence aloud, including draft wording, reasons and the summary.** Say one thing at a time. Aim for about 12 words per sentence. At 20 words, look for a second thought and split it off. Use more sentences when needed. Never cut a necessary step to hit a word count.
4. **Use everyday words.** Replace specialist terms with what the reader will see or do. Keep a technical term only when they need it to find a setting or ask for help. Explain it on first use.

If a step has several requirements, write the list the reader can use. For example, replace “State that customers need their order number, the email used at checkout and a photo of the damage to request a refund” with:

> On the returns page, add this checklist under “Request a refund” (draft).
>
> Have these ready:
> - Your order number
> - The email address you used at checkout
> - A photo of the damage

| Draft | Rewrite |
| --- | --- |
| Improve internal linking to pricing. | On the homepage, link the words “See pricing” to the pricing page. |
| Show how to use the booking form. | Add a sample booking below the form. Use “Book a haircut” (draft). Walk through choosing a stylist, picking a time and checking the confirmation email. |
| Assuming a 5% click share on 600 monthly searches at a first-page ranking, the page could get 30 visits. | **Why** — Reaching the first page could bring about 30 visits a month in this example. **Evidence** — We assumed 5 clicks per 100 searches. At 600 searches a month, that works out to 30 visits. |
| Test a new title (12,400 impressions, 98 clicks). | **Do this** — Try the title “Accounting software for small businesses” (draft). **Facts** — 12,400 appearances in Google search results · 98 clicks. **Why** — Fewer than 1 in 100 appearances led to a click. We don’t know whether the title was the reason. |
| Implement a 301 redirect for the retired URL. | Ask your developer to send visitors from /plans to /pricing automatically. Request a permanent redirect (301). |

## Clean the copy

Now look at each line beside its heading, figures and neighboring text. Cut a repeated clause or a whole line when it adds nothing. Preserve worked examples, exact wording, prerequisites and the order of actions. If the example is long, break it into steps.

### The ladder

Check each line in order. Cut only the part that fails.

1. **Does this need to surface at all?** Is it something the reader would ever have wondered about, unprompted? If they would never have thought to ask, you are not answering a question, you are planting one. Nobody opens a keyword list wondering whether its totals count a keyword twice. "Page totals count each keyword group once" under the table makes them wonder whether they might.
2. **Does the label need to exist?** A line earns its place only when the thing beside it is meaningless without it. If the heading, the column header or the value already says it, the line is noise. A section headed "Keyword list" does not need "The keywords this research found, with their volume and difficulty" beneath it. A bare "260" does need "est. US searches a month" beside it: that one stays.
3. **Is it pre-empting something the reader would never have had to consider?** The tell: copy that rules out a failure, defends a choice or hedges, where it should say what was found. "The rankings lookup returned no rows, so positions come from the sampled results" is in a Why bullet because of something that happened during the research. The reader was not there, does not share your memory of it, and now has a worry they arrived without. What a tool did goes in "How this report was made", once. The same for "this does not mean the site is penalized" and "results may vary".
4. **Rewrite to remove the offending part. If nothing is left, delete the element.** Don't keep a line because there was a line there. A note is deleted, not shortened to a stub. A Why bullet that restated its step leaves the list, and a move left with one reason has enough.

### What survives

Copy stays when the reader cannot act without it:

- A real consequence at the moment of choosing. Under a step that merges two pages: "Links to the old address break unless it redirects." They need it before they start and cannot infer it. Had it gone on "so only merge once you are sure", that half would go: keep the consequence, cut the permission slip.
- A scope fact they cannot see. "We checked desktop searches in the US. We did not check the Canadian pages."
- What an empty result means and what to do next. "No AI answer named Acme. Check again once the comparison page is live."
- Units, scale or format on a bare value: "est.", the market, the date a position was seen.

Preserve the required sections, the byline and footer, each move’s benefit and the decisions in the tables. When there is no worthwhile action, keep the no-action verdict and next check.

## Verify before saving

Read the edited steps once more without the evidence. Could a beginner follow them without inventing the example? Restore missing details. Count every page the steps change when describing the work. Check that the verdict, first move, summary and chat agree. Compare numbers, units, dates, keywords, rankings and links with the research. Preserve material evidence and uncertainty. Never turn searches into people, visits into sales, or a possible explanation into a cause.

## Title and summary

- `title`: the report type, then what the report is about, in sentence case and under 120 characters: "Keyword research: self-hosted apps", "Competitive landscape: invoicing software". A report whose subject is simply the project's own site is just its type: "SEO audit". Never a generic "SEO report" or "Analysis".
- No date in the title. The date is on the byline under the heading, the Reports list shows when each report was last updated, and the data coverage period goes in the report body. Two cases name a time:
  - A report about a period names it, because the period is its subject: "Search check-in: November 2026".
  - When the project's reports (the recent ones are in `get_project_context`; `list_reports` has them all) show the title already belongs to an earlier report and this one is a new report, not a correction of that one, add the month and year: "SEO audit, December 2026". If the user wants two kept from the same month, add the day too.
- Omit the website from the title when the report is about the project's website. Compare hostnames, ignoring the protocol, `www.`, and trailing slash. If the subject is a different website, include its bare hostname, for example "Competitor analysis: example.com". Also include the subject hostname when the project has no website set. Never put `https://` or a full URL in the title.
- Use the same title in `save_report`, the HTML `<title>`, and the visible `<h1>` so the report list, share preview, and report agree.
- `summary`: markdown under 2,500 characters, in this order — the verdict, the leading recommendation and expected benefit (or why no material action is established), then the key evidence. This is what the report lists return and what you or another agent read instead of the HTML, so write it for a reader who will never open the page.

## The closing section: how this report was made

Every report ends with an `h2` titled "How this report was made" (id `how-this-report-was-made`). It is the only section with a fixed opening line: one sentence naming the skill that produced the report and linking its docs page, so a reader who was handed the link can learn what the workflow does and rerun it.

```html
<p>Generated by the <a href="https://openseo.so/docs/skills/seo-audit" target="_blank" rel="noopener">OpenSEO SEO Audit skill</a>, run by AGENT NAME on MONTH D, YYYY.</p>
```

The URL is always `https://openseo.so/docs/skills/` followed by the skill's directory name, exactly as written in that skill's Output format list. Copy it; do not guess a slug. Then two or three bullets as the skill describes them: which tools reported what, what you verified by hand, and what the report could not establish. Anything longer (the full list of checks, calculations, sources) goes in a closed `<details><summary>Evidence and methodology</summary>` block under them. A report written from a template keeps this section too, as its last one.

## HTML constraints

These are enforced by the viewer, not by taste. A report that breaks them renders blank or broken.

- **No external resources of any kind.** No web fonts, no CDN scripts or stylesheets, no images by URL, no `fetch`. Every request from a saved report is blocked. Inline all CSS in one `<style>` block.
- **Links open in a new tab.** Write every link as `<a href="..." target="_blank" rel="noopener">`. A plain link would navigate the report frame itself, replacing the report with a broken copy of the target. The exception is an in-page anchor (`href="#id"`, as in the contents rail), which stays in the document.
- **No executable `<script>`.** A report's own scripts never run, however they are written. The one interactive element is a widget the viewer renders itself from a `<script type="application/json">` data block inside a `<figure data-widget="…">` (the rank grid in `local-seo` is the first). That block is data, not code, and it is the only `<script>` tag a report may contain.
- **Rank grid labels.** Serialize the widget data as JSON, then replace every literal `<` in the JSON with `\u003c` before embedding it. For a label like `A < B`, the HTML source must contain `"A \u003c B"`. Keep the backslash so the viewer recovers the original label.
- **Charts are inline SVG or CSS bars**, with real `<text>` labels and a `viewBox`. Always print the numbers next to the chart too.
- **Aim under 80 KB.** The hard cap is 500,000 bytes, and the error says "the limit is 500 KB". Inlined images are the usual way people blow it. A filled report is normally 10-30 KB.
- **No backticks and no `${` anywhere in the HTML.** Codex passes the argument through a JavaScript template literal, where both are syntax. Use `<code>` for inline code and plain text everywhere else.
- **Finish the document.** The server rejects HTML that does not end with `</html>` as "stopped early". Write the whole page in one call rather than trailing off mid-section.
- **Keep the doctype, `<html>`, `<head>`, and `<title>`.** The app renders the whole document you save, not a fragment.

## After you save

- `save_report` returns `{ reportId, url, htmlBytes }`. The whole reply is at most three short bullets, then the link last on its own line as `Read the full report: <url>` (use `shareUrl` when public sharing was requested and succeeded). The bullets: the verdict, the leading recommendation and expected benefit if supported, and anything the user has to act on (a project you created, a question you need answered). Nothing else: no account of the run, no reviewer notes, no list of what worked, no restating the report. The report is how they learn; chat only points at it.
- The skill you are running appends its own research-log line; add one only if it does not: `update_project_context` with `updates: [{ appendResearchLog: { summary: "Report: <title>. Verdict: <conclusion>" } }]`, 1,000 characters at most.
- If the save fails, the error names the limit and the value. Fix that one thing and save again. Never paste the report into chat instead.

## Starter template

Copy this, keep the CSS as it is, and replace the ALL-CAPS placeholders and the example text. The verdict, the plan and at least one move are in every report that recommends something; repeat the move for each plan line. The other primitives show one example each: use the ones the data needs and delete the rest.

```html
<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>REPORT TITLE</title>
<style>
/* One light look, on screen and on paper. The report is read inside the app,
   which has its own theme toggle, and a saved document has no way to hear about
   it: a report that follows the OS scheme alone shows a black panel inside a
   light app for anyone whose two settings disagree. */
:root{--bg:#fff;--fg:#0a0a0a;--fg-2:#454545;--fg-3:#8f8f8f;--rule:#ebebeb;--rule-2:#dcdcdc;--sunk:#fafafa;
  /* The one token a report template may change. Left as the text color, so a
     report with no template looks exactly as it did before. */
  --accent:var(--fg)}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{background:var(--bg);color:var(--fg);margin:0;padding:0 24px 120px;font-size:18px;line-height:1.65;letter-spacing:-.003em;
  font-family:Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
.shell{max-width:1100px;margin:0 auto}
header{padding:40px 0 0;max-width:660px}
h1{font-size:clamp(34px,6vw,56px);font-weight:700;line-height:1.03;letter-spacing:-.035em;margin:0;text-wrap:balance}
.byline{margin:24px 0 0;font-size:16px;color:var(--fg-2)}
.body{display:grid;grid-template-columns:minmax(0,660px) 1fr;gap:0 64px;margin:48px 0 0}
/* Both explicitly in row 1: without it the rail auto-places into row 1 and
   pushes the article down a whole row, opening an empty band above the text. */
article{grid-column:1;grid-row:1;min-width:0}
.rail{grid-column:2;grid-row:1;font-size:14px;color:var(--fg-3);padding-top:6px}
.rail .sticky{position:sticky;top:40px}
.toc-label{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--fg-3);margin:0 0 10px}
.toc ol{list-style:none;margin:0;padding:0}
.toc li{margin:0 0 7px}
.toc a{color:var(--fg-2);text-decoration:none}
.toc a:hover{color:var(--fg)}
/* Below 900px the rail is dropped rather than stacked: a contents list above
   the report is a wall to scroll past on a phone, not a shortcut. */
@media (max-width:900px){.body{grid-template-columns:1fr}.rail{display:none}}
article p{margin:0 0 26px;text-wrap:pretty}
h2{font-size:30px;font-weight:600;letter-spacing:-.025em;line-height:1.2;margin:60px 0 22px;text-wrap:balance}
h3{font-size:20px;font-weight:600;letter-spacing:-.015em;margin:38px 0 14px}
a{color:var(--fg);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--rule-2)}
strong{font-weight:600}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.86em;background:var(--sunk);border:1px solid var(--rule);padding:1px 5px;border-radius:4px}
ul,ol{margin:0 0 26px;padding-left:22px}li{margin:0 0 11px}li::marker{color:var(--fg-3)}
li ul,li ol{margin:9px 0 0}li li{margin:0 0 6px;color:var(--fg-2)}
/* The first screen: the verdict, then the plan. The verdict is the largest
   text under the title, so the conclusion is what a scanning reader lands on. */
article p.verdict{font-size:clamp(21px,2.7vw,25px);line-height:1.38;font-weight:500;letter-spacing:-.018em;margin:0 0 8px}
.plan{list-style:none;counter-reset:plan;margin:0 0 8px;padding:0;border-top:2px solid var(--fg)}
.plan li{counter-increment:plan;display:grid;grid-template-columns:40px minmax(0,1fr);margin:0;padding:15px 0 16px;border-bottom:1px solid var(--rule-2)}
.plan li:last-child{border-bottom:none}
.plan li::before{content:counter(plan);grid-row:1/3;font-size:27px;line-height:1.15;font-weight:700;letter-spacing:-.03em;color:var(--accent)}
.plan a,.plan b{grid-column:2;font-weight:600;line-height:1.35;text-decoration:none}
.plan span{grid-column:2;font-size:16px;line-height:1.45;color:var(--fg-2);margin-top:4px}
/* One move: its size in figures, the steps in a box, the reasons in grey. The
   steps are the darkest block in the move, the reasons step back. */
article{counter-reset:move}
.move{counter-increment:move;margin:46px 0 0;padding:30px 0 0;border-top:1px solid var(--rule-2)}
.move h3{font-size:24px;line-height:1.24;letter-spacing:-.02em;margin:0 0 20px;text-wrap:balance}
.move h3::before{content:counter(move) ". ";color:var(--accent)}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:16px 28px;margin:0 0 26px}
article .facts p{margin:0;font-size:14px;line-height:1.4;color:var(--fg-2)}
.facts b{display:block;font-size:25px;line-height:1.15;font-weight:600;letter-spacing:-.025em;color:var(--fg);font-variant-numeric:tabular-nums;margin:0 0 5px}
article p.label{font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--fg-3);margin:0 0 10px}
.do{background:var(--sunk);border:1px solid var(--rule);border-left:3px solid var(--accent);border-radius:4px 10px 10px 4px;padding:18px 22px 8px;margin:0 0 24px}
.do p.label{color:var(--accent)}
.do ol,.do ul{margin-bottom:12px}
/* Steps: the ordered list in a "Do this" box. Each number sits in a circle and
   a line runs down through the circles; a step's parts hang off it as a
   nested list. An unordered list in the box stays a plain list. */
.do>ol{list-style:none;counter-reset:step;padding:0}
.do>ol>li{counter-increment:step;position:relative;margin:0;padding:0 0 13px 38px}
.do>ol>li::before{content:counter(step);position:absolute;left:0;top:3px;width:24px;height:24px;border-radius:50%;border:1.5px solid var(--accent);background:var(--bg);color:var(--accent);font-size:13px;font-weight:600;line-height:21px;text-align:center}
.do>ol>li::after{content:"";position:absolute;left:11px;top:32px;bottom:1px;border-left:1.5px solid var(--rule-2)}
.do>ol>li:last-child{padding-bottom:0}.do>ol>li:last-child::after{display:none}
.why{font-size:16.5px}.why li{color:var(--fg-2);margin:0 0 8px}
.note{border-left:2px solid var(--fg);padding:2px 0 2px 22px;margin:0 0 26px}
.note p{margin:0;color:var(--fg-2)}
.note p+p{margin-top:14px}
.tw{overflow-x:auto;margin:0 0 30px}
table{border-collapse:collapse;width:100%;font-size:15.5px;min-width:440px}
/* Headers wrap, so one that names its market and date does not push the table
   wider than the column. */
th{text-align:left;font-weight:500;font-size:14px;line-height:1.35;color:var(--fg-3);padding:0 20px 10px 0;border-bottom:1px solid var(--rule-2);vertical-align:bottom}
td{padding:13px 20px 13px 0;border-bottom:1px solid var(--rule);vertical-align:top;color:var(--fg-2)}
td:first-child{color:var(--fg)}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}td.n{white-space:nowrap}
td:last-child,th:last-child{padding-right:0}
tr:last-child td{border-bottom:none}
/* The rows the plan acts on. */
tr.pick td{color:var(--fg);background:var(--sunk)}
tr.pick td:first-child{font-weight:600;box-shadow:inset 3px 0 0 var(--accent);padding-left:12px}
details{border-top:1px solid var(--rule);padding:16px 0 0;margin:0 0 26px}
summary{cursor:pointer;font-size:16px;font-weight:600}
details[open] summary{margin:0 0 20px}
figure{margin:0 0 30px}
figcaption{font-size:14px;color:var(--fg-3);margin-top:8px}
.bars{display:grid;grid-template-columns:minmax(90px,170px) 1fr auto;gap:10px 12px;align-items:center;font-size:14px}
.bars .label{color:var(--fg-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bars .track{display:block;height:20px;background:var(--sunk)}
.bars .bar{display:block;height:100%;background:var(--accent);opacity:.16}
.bars .value{font-variant-numeric:tabular-nums;min-width:3ch;text-align:right}
svg{display:block;max-width:100%;height:auto}
hr{border:none;border-top:1px solid var(--rule);margin:60px 0}
footer{max-width:660px;margin:64px 0 0;padding:26px 0 0;border-top:1px solid var(--rule);font-size:15px;color:var(--fg-3)}
@media print{
  /* A zero top margin hides the browser's own print header (date, tab title);
     the bottom margin holds a page counter instead of the browser's URL line.
     The body padding supplies the visible page margins. */
  @page{margin:0 0 12mm 0;@bottom-center{content:counter(page) " of " counter(pages);font:10px -apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif;color:#8f8f8f}}
  body{background:#fff;color:#111;padding:14mm 16mm 6mm;font-size:11pt}
  .shell,.body{display:block;max-width:none}
  header{padding:0;max-width:none}
  h1{font-size:26pt}
  h2{font-size:15pt;margin:22pt 0 10pt}
  h3{font-size:12pt;margin:14pt 0 6pt}
  article,footer{max-width:none}
  .rail{display:none}
  .move{margin:20pt 0 0;padding:16pt 0 0}
  .move h3{font-size:14pt}
  article p.verdict{font-size:14pt}
  .facts b{font-size:16pt}
  h1,h2,h3,.label{break-after:avoid}
  table,figure,.note,svg,.plan li,.facts,.do li{break-inside:avoid}
  .do,tr.pick td{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  tr,td,th{break-inside:avoid}
  p,li{orphans:3;widows:3}
  thead{display:table-header-group}
  .tw{overflow:visible}
  table{font-size:10pt;min-width:0}
  .byline,footer,figcaption{font-size:9.5pt}
  svg,.bars .bar,.bars .track{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  a{text-decoration:none}
}
</style></head>
<body><div class="shell">

<header>
  <h1>REPORT TITLE</h1>
  <p class="byline">Prepared for NAME · MONTH D, YYYY · MARKET THE NUMBERS ARE FOR</p>
</header>

<div class="body">
  <aside class="rail"><div class="sticky">
    <p class="toc-label">Contents</p>
    <nav class="toc" aria-label="Contents">
      <ol>
        <li><a href="#what-to-do">What to do</a></li>
        <li><a href="#data-section-heading">DATA SECTION HEADING</a></li>
        <li><a href="#how-this-report-was-made">How this report was made</a></li>
      </ol>
    </nav>
  </div></aside>
  <article>

    <p class="verdict">Add a downloadable invoice to your freelance invoice page. Visitors can see an example but have no file to fill in.</p>

    <h2 id="what-to-do">What to do</h2>
    <ol class="plan">
      <li><a href="#move-1">Add a downloadable invoice to your freelance invoice page</a><span>1,300 estimated US searches a month for “freelance invoice template”</span></li>
      <li><a href="#move-2">THE SECOND ACTION</a><span>ITS FIGURE · WHERE THINGS STAND TODAY</span></li>
    </ol>

    <section class="move" id="move-1">
      <h3>Add a downloadable invoice to your freelance invoice page</h3>
      <div class="facts">
        <p><b>1,300</b> est. US searches a month</p>
        <p><b>Not in top 20</b> where the page stands today</p>
        <p><b>One page</b> to update</p>
      </div>
      <div class="do">
        <p class="label">Do this</p>
        <ol>
          <li>Make an editable copy of the example on your <a href="URL" target="_blank" rel="noopener">freelance invoice page</a>.
            <ul>
              <li>Leave blank spaces for the client’s name, the work and the amount due.</li>
            </ul>
          </li>
          <li>Link the file just above the example. Try “Download the invoice template” as the link text.</li>
          <li>Open the link in a private window to check that anyone can download the file.</li>
        </ol>
      </div>
      <p class="label">Why</p>
      <ul class="why">
        <li>Freelancers looking for a template can fill in their own details without recreating the invoice.</li>
      </ul>
      <div class="tw">
        <table>
          <thead><tr><th>Query</th><th class="n">Est. US searches a month</th><th>Position, US, MONTH D</th></tr></thead>
          <tbody>
            <tr class="pick"><td>the query this move acts on</td><td class="n">1,300</td><td>Not in the first 20 results</td></tr>
            <tr><td>a close variant</td><td class="n">590</td><td>#14 (page 2)</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <h2 id="data-section-heading">DATA SECTION HEADING</h2>
    <p>One line: what the reader does with this.</p>

    <figure>
      <div class="bars" role="img" aria-label="Monthly volume: alpha 1,300, beta 590">
        <span class="label">alpha</span><span class="track"><span class="bar" style="width:100%"></span></span><span class="value">1,300</span>
        <span class="label">beta</span><span class="track"><span class="bar" style="width:45%"></span></span><span class="value">590</span>
      </div>
      <figcaption>One row per item; the widest bar is 100% and the rest are scaled to it.</figcaption>
    </figure>

    <div class="note"><p>One limit that changes how to read a number above.</p></div>

    <h2 id="how-this-report-was-made">How this report was made</h2>
    <p>Generated by the <a href="https://openseo.so/docs/skills/SKILL-NAME" target="_blank" rel="noopener">OpenSEO SKILL TITLE skill</a>, run by AGENT NAME on MONTH D, YYYY.</p>
    <ul>
      <li><strong>Tools:</strong> which OpenSEO tools reported which numbers.</li>
      <li><strong>Verified:</strong> what you checked against the live site by hand.</li>
      <li><strong>Not established:</strong> what the research could not show.</li>
    </ul>
    <details>
      <summary>Evidence and methodology</summary>
      <p>The full list of checks, calculations and sources, when there is more than the bullets above hold.</p>
    </details>

  </article>
</div>

<footer>Prepared with OpenSEO. Data as of MONTH D, YYYY.</footer>
</div></body></html>
```

## The primitives

The shape section says what goes in each; this is how each is marked up.

- **Header**: `h1` (the report title) and `.byline`: who it is for, the date, and the market the numbers are for ("Prepared for badseo.dev · September 3, 2026 · US searches, estimated").
- **`.verdict`**: one `p`, first thing in the article.
- **`.plan`**: an `ol` under the "What to do" `h2`. Each `li` holds a link to its move (`href="#move-1"`) and a `span` with what it is worth. The CSS draws the numbers; do not type them.
- **`section.move`**: carries the id its plan line links to. Inside: `h3` (numbered by the CSS), `.facts`, `.do`, the Why list, then at most one table.
- **`.facts`**: two or three `p` elements, each a `b` (the figure) followed by its label.
- **`.do`**: the boxed steps, the most visible block in a move. A `p.label` reading "Do this", then an `ol` as the box's direct child. The CSS draws that `ol` as steps: each number in a circle, a line running down through the circles. Nest a `ul` inside a step for its parts. Steps are for actions taken in order, so never write them as a paragraph; when the items have no order, use a `ul`, which stays a plain list.
- **`.why`**: a `p.label` reading "Why", then `ul.why`. Reasons only; an instruction that turns up here belongs in `.do`.
- **`.rail` contents**: the table of contents, sticky beside the text on a wide screen, dropped on a phone and in print. Every `h2` has an id (the kebab-case of its text) and a contents entry. In-page anchors, here and in the plan, are the one kind of link that must **not** use `target="_blank"`.
- **`h2` / `h3`**: `h2` opens a section; outside a move, `h3` names a sub-part of one. Do not skip levels.
- **`.note`**: a left-ruled callout for a limit that changes how to read a number. Two in a report at most.
- **`.tw` table**: every numeric column gets `class="n"` on both the `th` and the `td`. The market, date and "est." go in the header, the long-text column goes last, and `tr.pick` marks the rows the plan acts on. A wide table scrolls on a phone and clips in print.
- **`figure` + `.bars`**: one small bar chart where a comparison reads faster than a sentence. One row per item: `.label`, a `.track` holding a `.bar` whose inline width is the value as a percentage of the largest, and `.value`. Inline SVG is fine for anything that is not a bar chart; give it a `viewBox` and real `<text>` labels.
- **Widget figure**: a `figure` with a `data-widget` name, a JSON data block the viewer reads, the static drawing as the fallback, and a `figcaption`. Only the widgets a skill documents exist; the viewer ignores any other name and shows the fallback.
- **`details`**: closed by default; the viewer opens it for printing. For evidence and long tables a reader checks but does not need in order to act. Never put a move or a step inside one.
- **`footer`**: one line: the sign-off and the data date.

## Guardrails

- Before `save_report`, simplify the finished draft, clean the copy and verify it against the research. Check the longest step and the longest reason. Split stacked instructions, lists in sentences and explanations interrupted by statistics.
- Do not narrate the run in chat. Three bullets and the link is the ceiling, not the floor.
- Do not restyle the template per report. One look, kept good, is the point. A report template may set `--accent`, the byline (for example `Prepared for NAME` or a `Prepared by` sign-off; the date stays on it), and the footer; nothing else in the CSS changes.
- Do not paste the report body into chat, and do not offer to write it to a local file instead. The report lives in the project.
- Do not save a report into a project you were not asked about. `save_report` takes the `projectId` the skill is already working in.
- Do not invent a number to fill a table cell or a figure. Write `unknown` and say why in a `.note`.
- Do not end a finding on an observation. If it leads to an action, it is a move or a step in one; if it does not, it is a row in a data section, with the decision in its last column.
