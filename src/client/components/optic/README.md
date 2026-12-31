# Optic: OpenSEO's interface

Optic is the glass finish the whole app now wears, plus the components and
rules that make pages feel like one product. Keyword Research
(`src/client/features/keywords/optic/`) is the reference page: when in doubt,
do what it does.

## What it should feel like

A calm, precise work tool. The page is a canvas inset from the sidebar's
ground, and panels on it are flat: a face one step up and a hairline, no sheen.
In dark the step is bigger, with a lit top edge and a soft shadow, so panels
part from the canvas. The glass is kept for what is chosen or floats: glass
lozenges for the selected tab or segment, a glass strip for the focused row,
and frosted glass for the search bar, tips, the selection bar, menus and
dialogs. Nothing refracts: frost is one blur and one tint from edge to edge,
with a lit rim (`o-lens`). The material is there, but craft comes first:
nothing collides, nothing jumps, every edge lines up. The owner judges dark
mode at 2x first, because flaws show most there.

## Rules the owner has called out (do not repeat these mistakes)

1. **No layout shift while editing.** Controls that change what a table shows
   (filters, sliders, toggles inside a sheet) edit a draft. The table updates
   when the sheet is applied or closed, with a live count on the apply button
   ("Show 25 of 149 keywords").
2. **Hints and notes keep their spacing.** A hint under a field sits 10px below
   it, aligned with the field's text, never jammed against it. Margins on `p`
   must not be wiped by resets.
3. **Inline controls are centred and never doubled up.** A clear button sits on
   the field's vertical centre; once a value is chosen it replaces the chevron
   instead of sitting after it.
4. **Every column earns its place.** Drop columns that repeat what the page
   already shows elsewhere or that add noise (the 12-month sparkline was cut).
5. **The page title and the search bar are one composition.** Title (and open
   searches as tabs) on one row; the search bar spans the full content width
   below it, aligned with the panels.
6. **Selection fills its container.** A selected row is a flush strip with a
   2px leading edge; the selected segment is a glass lozenge inside its
   container's padding. The current sidebar row is a flat fill with the icon
   in the accent, and the page's title names the same view.
7. **Nothing covers content at rest.** The selection bar lives in a dock that
   opens below the scroll area only while rows are selected.
8. **Text is never in `--o-ink-4`.** That shade is for decoration only;
   secondary text is `--o-ink-2`, tertiary `--o-ink-3`.
9. **One job, one progress sign.** A running job (a check, a run, a crawl)
   shows its progress once: a `JobMeter` in the place of the button that
   started it. Everything else waits quietly (dashes, small pending dots,
   "Not searched yet") and fills in place as results land. No spinner per
   cell, pin or panel, and no banner repeating the meter.
10. **The way back leads the title row.** A page inside an area (one audit,
    one business, one report) uses `PageHead` with `parent`: "Site Audit ›
    openseo.so". The parent link sits where the area's title sat on the page
    you came from. Never a back button among the actions or a small link
    above the title. Actions on the right act on the object only.
11. **A skeleton is the thing it stands for.** Loading shows the real
    component with ghost content (`DataGrid` with `loading`), and a section
    that will appear holds its place. A list that usually starts empty loads
    as its empty message's shape (`GhostMessage` in the workspace layout).
    When a query decides whether a panel exists at all, the page waits for it
    rather than reflowing when it lands.
    Use `PreviewSlot` to show early rows in the summary's space. Its children
    are decorative skeletons only, with no controls. Keep adjacent panels
    mounted while the preview is visible. Use `ChartSkeleton` for bar charts
    and `SkeletonRows` for short lists without table headings.
    `check.mjs` measures this: nothing may move once the page has painted.
12. **One shape for first runs and setup screens.** `Panel` +
    `SectionMessage size="page"`: an inline icon, the title, a sentence or
    two, then the action on the text edge, and `StartSteps` when the feature
    takes a few steps. No centred icon tiles, no centred art. A setup screen
    renders inside its page, under the page's title (`GateFrame`).
13. **Text shares one edge.** In a panel, text starts at the pad; after a
    leading icon it starts at pad + `--o-lead-ic` + `--o-lead-gap` (32px).
    Heads, messages, steps, tiles and list rows all use the lead box, so the
    edges line up down the page. A `SectionMessage` brings its own padding:
    put it straight in a panel or a flush body, never inside another pad.
    Above the panels, the page title, breadcrumb, actions and view tabs sit
    flush with the panels' outer edges (full content width).
14. **One primary button per view.** The next step is primary; every other
    action is secondary or quiet. A dialog is its own view.

## Tokens and classes

All styling is in `src/client/styles/optic.css`, active under
`html[data-finish="optic"]` (always on inside the app shell). Use the tokens,
never raw colours:

- Space: 4px scale. Gutter 24, gap between panels 16, panel padding 20, cell 12.
- Radii: panels 14 (`--o-r-panel`), controls 9 (`--o-r-ctl`), small 6, tick 4.
  Nested radii are concentric (a 40px button inset 5px in a 50px bar).
- Type: Instrument Sans, one scale: 12 (labels, hints), 13 (body), 15 (panel
  titles, inputs), 20 (object titles), 24 (page titles, big numbers).
- Ink: `--o-ink` primary, `--o-ink-2` secondary, `--o-ink-3` tertiary.
- Surfaces: `--o-ground` (sidebar) < `--o-canvas` (the page) < `--o-slab`
  (flat panels, edged with `--o-slab-edge`; in dark also `--o-slab-lip` and
  `--o-slab-shade`). Glass faces above them:
  `--o-raised` (buttons, chips) < `--o-bar-face` (search, bands) <
  `--o-float-face` (menus, dialogs).
- One accent (`--o-accent`), plus semantic good/warn/bad/info and the KD and intent
  scales. Charts use `--o-bar` at rest and `--o-bar-on` plus a
  `--o-bar-glow` halo for the hovered bar; `--o-bar-dim` is for the other
  bars when one is yours.

Shared shadcn popovers, menus, comboboxes, selects, tooltips, dialogs, alert
dialogs and toasts are restyled as glass automatically. Prefer them over custom
popups. Shared form fields (input, textarea, select, input group, field label,
hint and error) get the Optic well by default, from a cascade layer any page
rule overrides; give a plain `<input>` the class `o-input`.

## Components (`@/client/components/optic`)

| Need                                                 | Use                                            |
| ---------------------------------------------------- | ---------------------------------------------- |
| Page scroll and the dock under it                    | `PageFrame`                                    |
| Page title (+ description/actions, or + search tabs) | `PageHead`                                     |
| Page inside an area: "Area › object" breadcrumb      | `PageHead` with `parent` (an `o-crumb-link`)   |
| A running job's progress, in its button's place      | `JobMeter`                                     |
| Open searches as tabs                                | `SearchTabs`, imported from `optic/SearchTabs` |
| A flat panel and its header row                      | `Panel`, `PanelHead`                           |
| Empty, error, waiting, done, out of credits          | `SectionMessage` (`tone`: ok, warn, bad)       |
| First visit: what it does and the first action       | `Panel` + `SectionMessage size="page"`         |
| The steps a feature takes, under that message        | `StartSteps`                                   |
| Any table                                            | `DataGrid` (+ `Pager`)                         |
| A table while it loads                               | `DataGrid` with `loading` (column `ghost`)     |
| Row actions that always show (Restore, Download)     | `DataGrid` with `actionsVisible`               |
| A wide table: scroll sideways, first column pinned   | `DataGrid` with `scrollX`                      |
| Selection actions                                    | `SelectionDock` in `PageFrame`'s `dock`        |
| Export                                               | `ExportMenu` (`trigger`: button, dock or icon) |
| The Filter button, its sheet and the applied chips   | `FilterSheet`, `FilterChip`                    |
| A dialog: a short form or a guided step              | `GlassDialog`                                  |
| Asking before a destructive or costly action         | `ConfirmAction`                                |
| A button with a pending state                        | `Btn` (`btnClass` for a link)                  |
| Copy text, or text that is fetched first             | `CopyButton`                                   |
| Copy a list                                          | `copyLines`                                    |
| Segmented control with a sliding lozenge             | `Seg`                                          |
| Checkbox, switch, spinner                            | `Checkbox`, `Switch`, `Spinner`                |
| Info icon with help on hover, focus or tap           | `InfoTooltip`                                  |
| Solid color with editable hex                        | `ColorPicker`                                  |
| Number range with histogram                          | `RangeFilter`                                  |
| Difficulty, intent                                   | `Difficulty`, `IntentLabel`, `difficultyBand`  |
| A site's icon                                        | `Favicon`                                      |
| Numbers                                              | `fmtInt`, `fmtCompact`, `fmtDecimal`           |
| "/" and "f" shortcuts                                | `usePageShortcuts`                             |

Buttons are plain elements with classes: `o-btn` plus `o-btn-primary` (one per
view), `o-btn-secondary`, `o-btn-quiet`; sizes `o-sm` (28px), default (32px),
`o-lg` (40px); `o-icon-btn` for square icon buttons. `o-btn-danger` (red text)
opens a destructive confirmation and `o-btn-destroy` (solid red) confirms it.
Chips are `o-chip`.

## Page anatomy

```
PageFrame
  head: PageHead            title, description or tabs, actions (scrolls away)
  band: search/filter bar   scrolls with the page (optional)
  children: panels          summary first, then the main table or list
  dock: SelectionDock       only when rows can be selected
```

Summary before detail: open each page with the two or three numbers or
findings that matter, then the evidence. Every list ends in an action.

## States: enumerate them, then screenshot every one

Before calling a page done, list its states and capture each in dark at 2x,
then light. At minimum:

- First visit / empty (no data yet, nothing searched, feature not set up)
- Loading (first load), and loading more / refetching with data on screen
- Partial (part of the page has data, part is still coming)
- Error per section (and out of credits where a call is paid), with data kept
  on screen when a refetch fails
- Populated with typical data, with very long text (long keyword, long URL,
  long project name), with one row, with hundreds of rows
- Filtered, filtered to nothing, sorted each way, paged
- Hover, focus (keyboard), selected, current row
- Every menu, popover, combobox, dialog and toast open
- Widths 1920, 1280, 640 (a laptop at 200% zoom) and 390; dark and light

Look at every image. Hunt for 1–2px misalignments, controls not on the same
centre line, doubled icons, cramped hints, text in the wrong shade, layout that
jumps when something changes, wrapping at narrow widths, and anything covered.

## Check before you ship

`node .agents/skills/design-pass/scripts/check.mjs --set .agents/skills/design-pass/scripts/sets/survey.mjs --focus`
(with the dev server on :3151) checks every page at 390 and 1280 for the rules
a screenshot can't prove: the page scrolling sideways, anything sticking out of
its panel, more than one primary button, panel text off the shared edge,
layout shift while data loads, and Tab stops without a focus ring. Add your
page to a shot set (`.agents/skills/design-pass/scripts/sets/`) and run it on that set with
`--only`. It exits non-zero on a failure.

A full design pass (screenshots of every state, an independent critique, the
fixes) is the `design-pass` skill; the vocabulary and the decisions on record
are in `docs/maintainers/design-language.md`.
