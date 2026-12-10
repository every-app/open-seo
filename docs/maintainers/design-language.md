# Design language

How we judge OpenSEO's interface, in words precise enough that two people (or
two agents) looking at the same screenshot reach the same finding. Optic
(`src/client/components/optic/README.md`) says what the parts are; this file
says how to critique a page built from them and what "done" means.

Use it three ways: as the vocabulary for a review ("the stepper has a gulf of
evaluation" rather than "the progress is unclear"), as the checklist before a
page ships, and as the loop in `.agents/skills/design-pass/SKILL.md`.

## Principles

1. **The page is always named.** Every state of a page (first visit, setup,
   loading, error, empty) keeps the page's title row. The nav item you
   clicked must still name the page you are on (object permanence). Setup
   screens render inside the page through `GateFrame`, never as a floating
   card in the middle of the viewport.
2. **States are designed, not placeholders.** An empty, waiting or failed
   section says what is true, what to do, and puts the action where it will
   live once there is content. Left-aligned, at the content's start
   (`SectionMessage`). No centred icon tile + bold line + grey line + button:
   it reads as a stub, and it pulls the eye to the middle of a blank panel.
3. **One surface per level.** Ground → panel → control. A box inside a card
   inside a panel muddles figure-ground; use spacing and a hairline instead.
4. **Summary before detail.** The two or three numbers that answer "how am I
   doing" come first; the table that proves them comes after.
5. **One primary action per view.** Squint at the page: the one solid accent
   button is the thing to do next. Everything else is secondary or quiet.
6. **Show what is true and what it costs** (trust calibration). Measured data,
   estimates and AI output look different; a paid action states its credit
   cost before it runs; a running job shows one progress sign in the place of
   the button that started it.
7. **Same thing, same look** (perceptual uniformity, cognitive stickiness).
   One brand lockup, one card frame for every page outside the app, one
   message pattern, one first-run shape per kind of page.

## Vocabulary

Each term is followed by what it means here and how to check it. "Touch" terms
are listed because they come up; most translate to pointer and keyboard on a
desktop web app.

### Perception and attention

| Term                           | Here                                                                       | Check                                                                                     |
| ------------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Figure-ground                  | Text and controls stand clearly off their surface; surfaces off the ground | Squint: can you tell panel from ground, control from panel? Count nested surfaces (max 3) |
| Visual weight                  | Size, contrast and fill decide what is seen first                          | The heaviest element is the primary action or the key number, never a decoration          |
| Salience / attentional capture | Colour and motion pull the eye                                             | Accent and red appear only on the thing to act on or the exception                        |
| Visual rhythm                  | Repeating spacing makes a page scannable                                   | Gaps come from the 4px scale; panel gaps all 16, panel padding all 20                     |
| Perceptual uniformity          | Equal steps look equal (ink levels, colours, sizes)                        | Secondary and tertiary text are distinguishable; status colours have equal lightness      |
| Change blindness               | A change the eye misses                                                    | Updated numbers or rows briefly mark themselves; nothing important changes off-screen     |
| Inattentional blindness        | A message where nobody looks                                               | Errors sit next to what failed, not in a banner far away                                  |

### Typography and geometry

| Term                           | Here                                                                | Check                                                                                            |
| ------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Tabular figures                | Digits of equal width in columns and counters                       | Numbers in a column line up; a changing value does not jitter (`tabular-nums`)                   |
| Baseline alignment             | Text side by side shares a baseline                                 | A number and its unit, a label and its value, sit on one line                                    |
| Kerning                        | Spacing between letter pairs                                        | Domains read as domains: "openseo.so", never "openseoso" (see the full-stop face in `optic.css`) |
| Optical alignment              | Aligned to the eye, not the box                                     | Icons with text are centred on the cap height; a play or arrow icon is nudged to look centred    |
| Optical centering              | A centred block looks centred                                       | Vertically centred content sits slightly above the true middle                                   |
| Optical size / glyph overshoot | Round letters dip past the baseline; small text needs more tracking | Small caps-like labels are not tracked tight; 24px titles use -0.02em, 13px body 0               |
| Dynamic type size              | Text grows with the user's settings                                 | Zoom to 200%: nothing clips, nothing overlaps                                                    |

### Navigation and information

| Term                   | Here                                       | Check                                                                                            |
| ---------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Information scent      | Labels predict what is behind them         | Each nav label, button and link says where it goes or what it does                               |
| Information foraging   | People follow the strongest scent          | The first screen of each area shows what it can answer (Domain Overview's "What a lookup shows") |
| Progressive disclosure | Advanced options one step away             | At most two levels; the common path needs none of them                                           |
| Faceted navigation     | Filters on independent dimensions          | Filters combine, show counts, and live in the URL                                                |
| Semantic distance      | How far a word is from what the user means | Product words ("tracker", "run") are introduced before they are used alone                       |

### Interaction and cognition

| Term                                                                 | Here                                                                                    | Check                                                                                         |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Affordance                                                           | It looks like what it does                                                              | Clickable rows show a hover and a chevron; static rows don't pretend                          |
| Natural mapping                                                      | Layout matches meaning                                                                  | Rank up is green and points up; a bar's length matches its value                              |
| Gulf of execution                                                    | How hard it is to find how to act                                                       | The next step is a visible button, not a hidden menu                                          |
| Gulf of evaluation                                                   | How hard it is to tell what happened                                                    | After any action, the screen shows its result or progress within 100 ms                       |
| Direct manipulation                                                  | Act on the object itself                                                                | Edit a value where it is shown; drag what is draggable                                        |
| Mode errors                                                          | Acting in the wrong mode                                                                | A mode (selection, editing) is visibly on, and Escape leaves it                               |
| Premature commitment                                                 | Forced to decide before you can know                                                    | Setup asks for the minimum; country and language are defaulted and disclosed                  |
| Cognitive offloading                                                 | The interface remembers so you don't                                                    | Suggested searches, recent items, prefilled domains                                           |
| Cognitive stickiness                                                 | Habits carried between pages                                                            | The same control behaves the same way on every page                                           |
| Fitts's law                                                          | Big, near targets are fast                                                              | Primary buttons ≥32px tall; click areas extend past small icons (24px minimum, 44px on touch) |
| Steering law                                                         | Narrow paths are slow                                                                   | Menus and submenus don't close when the pointer cuts a corner                                 |
| Hover intent / hysteresis                                            | Don't react to a pointer passing through                                                | Tooltips and hover cards wait ~300 ms and stay while the pointer heads to them                |
| Touch tolerance                                                      | Hit areas larger than the visual                                                        | On phones, rows and chips have 44px targets                                                   |
| Input buffering                                                      | Keystrokes typed during a transition aren't lost                                        | Type into the search right after the page opens; nothing is dropped                           |
| Gesture disambiguation, pointer capture, pointer cancellation        | Telling a click from a drag; keeping a drag when the pointer leaves; aborting on cancel | Range sliders and drag handles keep tracking outside their box and revert on Escape           |
| Haptic feedback, inertial scrolling, rubber-banding, scroll snapping | Native touch physics                                                                    | Mostly not ours: never fight the browser's scroll; snap only carousels                        |

### Motion and responsiveness

| Term                                                  | Here                                               | Check                                                                                             |
| ----------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Perceived latency                                     | How fast it feels                                  | Feedback < 100 ms; > 1 s shows progress; > 10 s shows what is happening and allows leaving        |
| Frame interval stability                              | No dropped frames                                  | Scrolling a 500-row table and opening menus stay smooth                                           |
| Spring / interruptible animation, velocity continuity | Motion that can be reversed mid-way without a jump | Only transform and opacity animate; under 200 ms for UI; reduced motion turns movement into fades |
| Object permanence / spatial continuity                | Things don't vanish or teleport                    | A panel that opens grows from its trigger; a page keeps its title through loading                 |
| Optimistic updates                                    | Show success before the server confirms            | Only for cheap, reversible actions (rename, tag); roll back visibly on failure                    |
| Progressive rendering                                 | Show what is ready                                 | Sections fill in as their data lands; no full-page spinner when part is ready                     |

### State and reliability

| Term                                           | Here                                                | Check                                                                         |
| ---------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------- |
| State persistence / restoration                | Settings and place survive reloads                  | Filters, sort, tab and step live in the URL                                   |
| Scroll anchoring / scroll restoration          | Content doesn't jump; Back returns to the same spot | Loading rows above doesn't move what you are reading                          |
| Focus management                               | Focus goes somewhere sensible                       | Dialogs trap focus and return it; a failed form focuses the first error       |
| Task resumption latency                        | Time to pick up where you left off                  | A running audit or setup is found again after leaving the page                |
| Idempotency / race conditions                  | Double clicks and fast typing are safe              | Double-submit charges once; the last search typed wins                        |
| Eventual consistency                           | Data that settles later                             | Say "updating" rather than showing stale numbers as final                     |
| Finite state machines                          | Every state is named and drawn                      | List each component's states before designing it (see the matrix below)       |
| Graceful degradation / progressive enhancement | Works without the extras                            | A missing API key or blocked site shows a reason and a next step, not a blank |
| Local-first / offline-first                    | Works without the network                           | Not a goal for OpenSEO; do show a clear message when offline                  |

### Accessibility and AI

| Term                              | Here                                       | Check                                                        |
| --------------------------------- | ------------------------------------------ | ------------------------------------------------------------ |
| Situationally induced impairments | Glare, one hand, a small screen            | Body text reaches WCAG 4.5:1; the page works at 390 px wide  |
| Mixed-initiative interaction      | The user and the AI each lead at times     | AI suggestions are offered, never applied silently           |
| Adjustable autonomy               | The user sets how much the AI does         | Agents' scheduled actions are visible and can be paused      |
| Trust calibration                 | People trust the AI as much as it deserves | AI output is labelled, cites its sources, and shows its cost |

## States to draw for every page

First visit or not set up · loading · partial · error per section (and out
of credits for paid calls) · populated (typical, very long text, one row,
hundreds) · filtered and filtered to nothing · hover, focus, selected · every
menu, dialog and toast. Widths 1280 and 390 (add 1920 for tables and 640 for
a laptop at 200% zoom), dark and light.

## Measurable rules

- Text contrast: body ≥ 4.5:1 (WCAG AA), hints ≥ 3:1; text never in `--o-ink-4`.
- Type scale only: 12, 13, 15, 20, 24. Weights 400, 500, 600.
- Spacing from the 4px scale; gutter 24, panel gap 16, panel padding 20.
- Radii concentric: an inner radius is the outer radius minus the inset.
- One solid accent button per view.
- Targets ≥ 24px on desktop, 44px on touch; inputs ≥ 16px font on touch.
- Numbers in tables and counters use tabular figures and right-align.
- Focus rings visible on every control, 2px, offset 2px, never covered.
- UI motion ≤ 200 ms, transform and opacity only, off under reduced motion.
- Nothing overflows its panel at 390 px; long text truncates with a title.
- Nothing moves once the page has painted: cumulative layout shift while data
  loads stays under 0.01.

`.agents/skills/design-pass/scripts/check.mjs` measures the overflow, primary, text edge, layout
shift and focus rules on every page in a shot set; run it before calling a
screen done.

## Decisions on record

- **Full stop on its own face** (2026-12-08). Instrument Sans kerns "e." and
  "o." so tightly that every domain read as one word. A separate `@font-face`
  for U+002E breaks the kerning run at the full stop only; other pairs keep
  their kerning.
- **Inline messages** (2026-12-08). `SectionMessage` is left-aligned with the
  icon on the title's line. Dashboard cards size to their message instead of
  centring it in a tall empty card.
- **One frame outside the app** (2026-12-08). Sign-in, sign-up, password and
  invitation pages use onboarding's frame: the lockup above a glass card. The
  MCP consent page keeps its own panel (`framed={false}`).
- **Labelled stepper** (2026-12-08). Onboarding names each step under its bar;
  done and current steps are filled; phones show "Step n of 4".
- **One text edge per panel** (2026-12-08). `--o-lead-ic` (20px) and
  `--o-lead-gap` (12px) set every leading-icon row: panel heads, messages,
  the GSC card, Get started steps, Rank Tracking steps. Text starts at
  pad + 32 in every panel.
- **One first-run shape** (2026-12-08). A page's first visit is a full-width
  panel with `SectionMessage size="page"`: inline 20px icon, 15px title,
  body and full-height actions on the text edge, an optional preview or
  steps row under a hairline. Dashboard cards keep the compact message.
- **One primary per view on the dashboard** (2026-12-08). Card actions are
  secondary; the accent is reserved for the page's next step.
- **The frame hangs from the top** (2026-12-08). Sign-in and onboarding are
  not centred vertically, so the lockup stays put between screens.
- **Chart series keep distinct hues** (2026-12-09, Carter and Ben). Rank
  position bands and other chart series each get their own high-contrast hue
  (rank: dark blue, sky blue, orange, grey), even when the data is ordered. A
  one-hue ramp was tried on 2026-12-08 and was harder to read. Only a band
  that falls under 3:1 against the panel changes, and only in that theme,
  keeping its hue (top 3 is a lighter blue on dark).
- **Touch tolerance** (2026-12-08). On coarse pointers every `.o-btn` has a
  44px hit area (`::after`) without changing the layout; inputs are 16px.
- **Actions on the title line** (2026-12-08). A page head's actions sit on
  the title's 32px line on every page, with or without a description, so they
  don't jump between pages.
- **A skeleton is the thing it stands for** (2026-12-08). A list's loading
  state is the same grid with ghost cells (same header, tracks, row height,
  hidden columns), and a page's title row keeps its loaded height. `DataGrid`
  measures its width before the first paint, so phones never paint desktop
  columns.
- **Start panels share the edge** (2026-12-08). Start panel heads always
  have an icon, and heads, tiles and favicon rows all use the lead box, so
  text starts at pad + 32 as in every other panel. Paired panels size to
  their content.
- **Headers a step below data** (2026-12-08). Column headers are `--o-ink-3`;
  cells keep `--o-ink` and `--o-ink-2`.
- **Difficulty keeps its traffic-light bands** (2026-12-08). KD is read as
  green to red across SEO tools. The number stays in ink; only the 28×4 bar
  carries the band.
- **The rules live in components** (2026-12-08). A pattern that every page
  repeats becomes an Optic component or prop, so new screens get it by
  default: `StartSteps` for a first run's steps, `DataGrid` `loading` for a
  table's skeleton, `SectionMessage` `tone="ok"` for a done state. The
  measurable rules are checked by `check.mjs`, so a full design pass is an
  occasional audit, not a step in every change.
- **Wait for what decides the layout** (2026-12-08). When a query decides
  whether a panel exists (the dashboard's Rankings, Settings' Every App
  section), the page waits for it or the section holds its place, rather
  than reflowing when it lands.
- **Setup and done states keep the page's name** (2026-12-08). The fix-payment
  page stays "Fix your payment"; "Your billing is up to date" is the message in
  its panel, as setup screens sit under their page's title.
- **Greet by name only when one was given** (2026-12-08). Email sign-ups store
  the address's local part as the name; the plans page doesn't greet with it.
- **Touch hit areas don't widen tables** (2026-12-08). A table clips its
  horizontal overflow on touch screens, so a row's last button's 44px hit area
  can't push the page sideways.
- **The font is preloaded** (2026-12-08). The page body renders on the
  client, so without a preload the browser asks for Instrument Sans only once
  text is on screen, paints the fallback and rewraps every line when it swaps.
  The root route preloads the latin file.
- **A ghost has the shape of what replaces it** (2026-12-08). A list that
  usually starts empty (connected agents, API keys) loads as `GhostMessage`,
  the empty message's shape, not a table row. A switch loads as a switch-sized
  ghost, and a section never renders nothing while it loads.
- **The page waits once for the plan banner** (2026-12-08). The banner's height
  is stored per browser. A browser that has never shown it keeps the page
  invisible (still loading) until the billing account lands, for at most 2s, so
  the banner doesn't push the page down on a first visit. `/` counts as a
  project page, since it opens one.
- **The project switcher keeps two lines' height** (2026-12-08), so a project
  without a domain, or the switcher loading, doesn't move the nav under it.
- **The project switcher leads the sidebar** (2026-12-09, refined 2026-12-10).
  A raised control (`--o-r-ctl`, matching the nav rows) above the nav, with the
  project's favicon or first letter at 20px (`--o-lead-ic`, aligned with the
  wordmark and nav icons, and matching header favicons elsewhere), the name in
  semibold and an up/down caret, so it outranks the current nav row without
  oversizing its mark. In light the face is half clear with a hairline and a lit
  edge and no drop shadow; a white face with a shadow jumped off the sidebar. A
  favicon fills the 20px tile (asked at 64px for crisp 2x/3x rendering, clipped
  to the corners, on white, under a hairline), so an opaque icon is the tile
  rather than a box inside it. Transparent icons can't be told apart without
  reading pixels, which the favicon service's missing CORS headers rule out, so
  all are full bleed.
- **Nothing refracts** (2026-12-09). Menus, popovers, selects, the search bar,
  chart tips and the selection bar share one frosted glass (`o-lens` for the
  bars and tips): one CSS blur and an even tint from edge to edge, a 1px rim lit
  from the key light, a faint Fresnel glow inside it and a crisp outline. The
  SVG lens it replaced left the rim clearer than the face, which read as a
  streaky frame in dark and kept text under a menu sharp at its edge; on the
  selected tab and the nav row the bend was too small to see.
- **Dark panels lift off the canvas** (2026-12-09). Dark panels sit 14 levels
  above the canvas (`#23282d` on `#151a1f`) with a 9.5% white hairline, a lit
  top edge and a soft shadow, still without a sheen. A 3% white face was too
  close to the canvas to read as a surface. Light panels are unchanged. Dark
  glass faces (the search bar, tips, menus) take the same neutral grey a step
  or two lighter; a slate-blue face at the panels' lightness read as a
  different material, not as raised.
- **Bars rest bright; hover glows** (2026-12-09, Ben). Chart bars rest in a
  clear accent blue a touch below the hovered bar (`--o-bar`, `--o-bar-on`), so
  a chart reads as data, not background. The hovered bar takes a soft glow in
  its own colour (`--o-bar-glow`) and a lit top edge, and its value and month
  go to full ink; the other bars stay as they are. Series charts (backlinks)
  rest at 86% of their colour. Comparisons where one bar is yours (share of
  voice) keep the others dim (`--o-bar-dim`) so yours stands out. The rank
  desktop line and the backlinks blue go lighter on dark, as top 3 did, to stay
  above 3:1 against the lifted panels.
- **Get started steps say it once** (2026-12-09). A step's row is a 13px
  semibold title over a 13px description in `--o-ink-3`. An open step adds a
  sentence only when it says more than the description (how to connect an
  agent, where New project lives); the research and invite steps go straight to
  their field or button.
- **Empty lists on phones move once** (2026-12-08). While a list loads, its
  page head shows its actions, as for a list with rows; when it turns out empty
  the start panel holds the one primary and the head drops them, so on phones
  the page moves up once. Accepted: lists with rows are the common case.
  `check.mjs` reports it as a warning.
- **Sam is a name** (2026-12-08, Ben). The in-app agent is "Sam" everywhere:
  screens, help pages, billing labels and the agent's own prompt. Never "SAM".
- **Cost lines don't guess a size** (2026-12-08). Until there is an estimate
  before a run, AI setup says "Research and a first run of your prompts use
  usage credits." instead of "a small amount", which promised a size it
  couldn't give.
