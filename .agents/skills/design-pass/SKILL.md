---
name: design-pass
description: Iterate on the design of one page, one workflow (onboarding, sign-in, a first run) or the whole app with screenshots, measurements and an independent critic, until it looks professionally designed and consistent. Use when asked to improve how a page looks or feels, polish a flow, do a design pass or design review, fix "lazy" empty states, or check a UI change against the design language.
metadata:
  internal: true
---

# Design pass

The loop is: shoot every state, look, measure, fix at the system level, shoot again, get an
independent critique, log it. Judge with the vocabulary and rules in
`docs/maintainers/design-language.md`; Optic (`src/client/components/optic/README.md`) says what
the parts are. Read both before the first round.

Most rules are already in the components (`SectionMessage size="page"`, `StartSteps`, `DataGrid`
`loading`, `GateFrame`, the lead tokens) and the measurable ones are checked by a script. For one
new or changed screen, build it from those parts and run the check (step 3); that is usually
enough. Run the whole loop for an audit of a page, a workflow or the app.

A pass has a **scope**: a page (`/p/$projectId/rank-tracking`), a workflow (sign-up → onboarding →
dashboard) or the app. Name it, and name the one job a person comes to it for. Everything below
is per scope.

## 0. Run the app with made-up data

- **Seeded, no auth** (most pages): `AUTH_MODE=local_noauth VITE_E2E_DOMAIN_FIXTURES=1
  VITE_E2E_KEYWORD_FIXTURES=1 pnpm exec vite dev --port 3151`. Fixtures fill keyword and domain
  results without paid calls. Use one project with data and one fresh project for first-run
  states (`--project <id>` on every tool).
- **Hosted auth** (sign-in, sign-up, onboarding, billing): a second worktree on port 3152 with
  `AUTH_MODE=hosted BYPASS_EMAIL_VERIFICATION=true`, then `node .agents/skills/design-pass/scripts/signup.mjs` to make
  a throwaway `design-<ts>@example.com` account and save its storage state.
- Never screenshot real customer data. Seed and fixture domains are fake; a layout that mishandles
  them is still a bug, the fake text is not.

## 1. List the states, then write a shot set

Draw the state matrix from the design language for the scope: first visit, setup, loading,
partial, error per section, out of credits, populated (typical, long text, one row, hundreds),
filtered to nothing, open menus and dialogs. Then put them in `.agents/skills/design-pass/scripts/sets/<scope>.mjs`:

```js
export default [
  { name: "keywords-results", path: "/p/{project}/keywords",
    run: async (page) => { /* type, click, open the menu: get the state on screen */ } },
];
```

Existing sets: `survey` (every page once), `onboarding`, `auth`, `populated` (results after a
search or a click), `hosted` (billing, plans, settings, menus and dialogs on the hosted
server, with `--storage` from `signup.mjs --finish`). Extend a set rather than shooting by hand, so the next round repeats it.

## 2. Shoot, sheet, look

```bash
node .agents/skills/design-pass/scripts/shoot.mjs --set .agents/skills/design-pass/scripts/sets/<scope>.mjs --project <id> \
  --out ~/.cache/openseo-design/<round>   # 1280 and 390, dark and light by default
node .agents/skills/design-pass/scripts/sheet.mjs --dir ~/.cache/openseo-design/<round> --match "-1280-dark" --cols 3 --out sheet.png
node .agents/skills/design-pass/scripts/sheet.mjs --before r0/x.png --after r3/x.png --out pair.png
```

Phone widths shoot as a touch phone (coarse pointer), so touch-only rules show. Shots wait for
skeletons to clear; a shot that still shows a skeleton is a loading state, not the design. Look
at the sheet for consistency between pages, then open single shots at full size for detail.

## 3. Critique in the design language's words

One finding per problem: the files, what is wrong **measured** (px, contrast, count), the
principle or term it breaks, and the fix. "The stepper has a gulf of evaluation: four bars, no
labels" beats "progress is unclear". Run the check first; it measures the rules a screenshot can't
prove (sideways scroll, overflow past a panel, more than one primary, text off the shared edge,
layout shift while loading, Tab stops without a ring) and exits non-zero on a failure:

```bash
node .agents/skills/design-pass/scripts/check.mjs --set .agents/skills/design-pass/scripts/sets/<scope>.mjs --project <id> --focus \
  [--widths 390,640,1280,1920] [--only name] [--base http://localhost:3152 --storage state.json]
```

Then measure what it doesn't cover instead of eyeballing:

```bash
node .agents/skills/design-pass/scripts/probe.mjs --url <url> --width 390 --overflow          # anything past its panel
node .agents/skills/design-pass/scripts/probe.mjs --url <url> --eval "<js returning JSON>"      # x offsets, sizes, styles
node .agents/skills/design-pass/scripts/zoom.mjs --url <url> --selector ".o-panel" --out z.png  # 3x crop for 1–2px detail
node .agents/skills/design-pass/scripts/zoom.mjs ... --css ".x{gap:8px}" --out b.png            # quick A/B before editing
node .agents/skills/design-pass/scripts/film.mjs --url <url> --every 100 --for 3000 --out film   # frames while it loads
```

Check every round, both themes:

- **The page is named** in every state; setup screens render inside the page (`GateFrame`).
- **One primary action** per view. Squint: the single solid accent button is the next step.
- **One text edge per panel.** Rows with a leading icon use `--o-lead-ic` + `--o-lead-gap`, so
  titles, messages and steps start at pad + 32. Measure it with probe.
- **States are designed.** First-run pages use `SectionMessage size="page"`; dashboard cards use
  the compact message. Never the centred icon tile + bold line + grey line + button.
- **Salience is earned.** Accent, green and red mark only something to act on or a real change
  (zero movement is neutral). Chart series, rank bands included, keep distinct high-contrast hues,
  never a one-hue ramp, even for ordered data; check contrast with the `dataviz` skill's validator.
- **Phones**: nothing past its panel (`--overflow`), search tools on their own line, long labels
  truncate.
- **Nothing moves when data lands.** `check.mjs` reports layout shift with what moved and by how
  much ("section.o-panel ↓96"); `film.mjs` shows how. A table's skeleton is `DataGrid` with
  `loading`; a section that may appear holds its place; a query that decides whether a panel
  exists is waited for before the page shows.
- **Copy**: information scent (labels say where they go), no text that refers to something not on
  screen, orphans fixed with `text-wrap: pretty` (`balance` for two-line small print).

## 4. Fix at the lowest level that fixes every instance

Order: a token (`optic.css` `:root`), then a shared component (`SectionMessage`, `StartSteps`,
`DataGrid`, `Panel`, `GateFrame`, `btnClass`), then the area stylesheet, then the page. When two
pages hand-build the same thing, move it into Optic and document it in its README, so the next
screen gets it for free. One fix in `SectionMessage`
reached 37 files; a page-level patch would have made 37 more patterns. Typecheck while editing
(`pnpm exec tsc --noEmit -p .`).

Gotchas met before:

- `light-dark()` takes colours only. For a shadow or layout difference per theme, select on
  `[data-theme="openseo"]` (light) / `[data-theme="openseo-dark"]`, or put `light-dark()` on the
  colour inside the shadow.
- A flex child that should shrink needs `min-width: 0` on every level, down to the text that
  truncates.
- An error code mapped to a generic message ("Please check your input") can land where there is no
  input. Check what the user did before showing a message that blames them.
- Before "fixing" odd data, check whether the seed caused it (a fake domain the backlink index
  rejects, a checklist count from seeded rows). Note it instead.
- Copy changes are product decisions: make them, and list them for the owner to approve.
- A shot set's `run` is called with more than the page; wrap helpers (`(page) => fn(page)`) so an
  extra argument doesn't land in a parameter with a default.
- An absolutely positioned pseudo-element (the 44px touch hit area) still counts as scrollable
  overflow: at the end of a table row it made phones scroll 2px sideways. `findOverflow` misses
  pseudo-elements; the page-scroll line in `check.mjs` catches it.
- On phones the sidebar is a drawer: open it (`Toggle sidebar`) before shooting its menus.
- A critic working from shots taken mid-load reviews skeletons. Shots wait for `.o-skeleton`,
  `.o-ghost` and `[aria-busy]` to clear; still check the timestamps before handing a folder over.
- Surfaces that sit together (search bar, inputs, cards, panels, menus) share a token. Before you
  report a round, read their computed `background-color` and `border-color` with `probe.mjs --eval`
  in both themes and list the values; one that differs is a bug unless the round meant it. On #1468
  (2026-12-09) Ben spotted the dark search bar's tint by eye across three rounds.

## 5. Reshoot, compare, repeat

Shoot the same set into the next round's folder, build before/after pairs, and look again. A
round ends when the shots show nothing a careful designer would flag at 1280 and 390 in both
themes.

## 6. Get an independent critic

After a round that changed a lot, start a fresh agent (not one that saw your reasoning) with only:
the design language, the round's shot folder, the previous critique, and the log's last round. Ask
for a table of the previous findings (fixed / partly / not fixed with evidence), at most 15 new
ranked findings with measurements and fixes, and up to five things to keep. It writes
`critique/r<N>.md` and edits no code. Act on it, then verify each fix in the next shots. Disagree
in the log when a finding is wrong (seed artefact, a rule that doesn't apply).

## 7. Log every round

Append to the pass's log (`~/.cache/openseo-design/LOG.md` or next to the shots): per round, what
changed, the principle behind it, and the commit. Commit once per round with a message that names
the changes. Add a line to "Decisions on record" in the design language when a round settles a
pattern others must follow.

## 8. Hand over

- A draft PR, never merged without the design owner's sign-off. The body lists, per page, what
  changed for users, and the copy changes to approve.
- A review page: before beside after at 1280 dark (and 390 where the phone changed), at most three
  bullets each, then what was not checked.
- Typecheck, `pnpm lint`, `pnpm format:write` on changed files, and one scoped test run for files with tests.
