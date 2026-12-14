# Pacioli's design system

Pacioli runs as a RealTimeX Local App, in a panel inside RealTimeX. Its approval UI (`ui/`) should look and behave like the app around it. The reference is **RealTimeX's design values**, those of the production RealTimeX desktop app. Pacioli takes those values: colours, font, radius, spacing and type scale. Its own Vue components match RealTimeX's look and behaviour. No RealTimeX file is copied.

## Principles

1. **Facts first, the agent beside them.** A line the Human scans always carries facts from the hashed content. The agent's words may be added, marked as the agent's, but never stand in for them (`lineParts` in `ui/src/lib/view.ts`).
2. **A consequential action stops at a human decision.** Approve and Reject open a confirmation that repeats the decision, the id, the totals, who decides and the reason. Only its own buttons close it.
3. **State is a signal, not decoration.** Colour says what state something is in (the meanings below), or who acts (the roles). It is never used only to look nice. Every colour has words or a shape beside it, so nothing depends on colour alone.
4. **Machine data in monospace.** Hashes, ids and document names use the monospace font. Amounts use tabular figures, aligned right.
5. **The Human's screen, the Human's choice.** The page follows the device's dark or light setting. The Human can pick one in the header, and that choice is the only thing the theme stores.

## Tokens

All colour values live in one file, `ui/src/theme.css`. A UI test (`ui/tests/testDesign.spec.ts`) fails on a Tailwind palette class (`gray-*`, `red-*` …), a hex value, `rgb()` or `hsl()` anywhere else in `ui/src`.

Tailwind (`ui/tailwind.config.cjs`) has only these semantic colours, so `bg-surface`, `text-text-muted`, `border-status-danger-border` and so on. The palette is left out, so a raw palette class builds nothing.

| Token                                                   | Means                                      | Dark                                 | Light                                                |
| ------------------------------------------------------- | ------------------------------------------ | ------------------------------------ | ---------------------------------------------------- |
| `bg`                                                    | The page                                   | `#1b1b1e`                            | `#f8fafc`                                            |
| `surface`                                               | A card                                     | `#1b1b1e` (the border sets it apart) | `#f8fafc`                                            |
| `surface-subtle`                                        | Group rows, opening and closing rows       | `#0e0f0f`                            | `#edf2fa`                                            |
| `chrome`, `chrome-hover`, `chrome-selected`             | The header and nav, as RealTimeX's sidebar | `#0e0f0f` / `#3f3f42` / white 30%    | `#edf2fa` / `#dce6f3` / `#d4e5f2`                    |
| `hover`                                                 | A row or tab under the pointer             | white 10%                            | black 5% (RealTimeX 10%; see Contrast)               |
| `text`                                                  | Body text                                  | `#ffffff`                            | `#0e0f0f`                                            |
| `text-muted`                                            | Labels, secondary lines                    | white 60%                            | `#5c5f60`                                            |
| `border`                                                | Cards, inputs, outline buttons             | `#3f3f42`                            | `#b9c2cc`                                            |
| `border-subtle`                                         | Table rows                                 | white 10%                            | `#d3d4d4`                                            |
| `accent`, `accent-hover`, `accent-fg`                   | The primary button                         | `#36bffa`, `#0ba5ec`, text `#0e0f0f` | the same                                             |
| `accent-text`                                           | Links                                      | `#36bffa`                            | `#075f86` (RealTimeX's ring `#0b79a8`; see Contrast) |
| `status-{info,success,warn,danger}-{surface,fg,border}` | The four states (below)                    | RealTimeX's values                   | RealTimeX's values                                   |
| `role-{human,agent}-{surface,fg,border}`                | Who acts (below)                           | Pacioli's                            | Pacioli's                                            |

Component CSS also reads `--color-input`, `--color-secondary`, `--color-destructive(-fg)`, `--color-focus`, `--color-overlay`, `--color-skeleton` and `--color-tabs-*`. Every one is in `theme.css` for both modes.

- **Radius:** `sm` 2 px, `md` 6 px (buttons, the textarea), `lg` 8 px (cards, alerts, inputs, the dialog), `xl` 12 px, `full` (badges).
- **Type:** `1rem` is 16 px, as in RealTimeX, so controls match it in pixels. Running text is 14 px. The scale is:
  - caption 12 px (`text-xs`);
  - control 14 px (`text-sm`);
  - section 18 px (`text-lg`);
  - title 24 px (`text-2xl`);
  - figure 24 px (`text-figure`, `--type-figure`; G3): a headline amount, with `font-semibold` and `tnum` (tabular figures). The amount never breaks; its currency may wrap below it (the gallery's Figures pattern).
- **Font:**
  - Dark mode uses Plus Jakarta Sans and light mode the system sans, as RealTimeX does.
  - The font is bundled in `ui/src/assets/fonts/` with its SIL OFL 1.1 licence beside it. Nothing loads from the network.
  - Monospace is the system monospace.
- **Focus:** a 2 px ring in the text colour, 2 px off the surface, on every control.

## Contrast

Every text colour on every surface it is drawn on is at least WCAG AA, 4.5:1, in both modes. That includes rows that can be under the pointer: a plain row, a pending row, the selected bank account. `ui/tests/testDesign.spec.ts` computes all of these pairs from `theme.css`, with transparent colours laid over the page, and fails below 4.5:1.

To get there, light mode differs from RealTimeX's values in three places (Spike 07 r2):

- **`accent-text` and the Human role:** `#075f86` rather than RealTimeX's accent ring `#0b79a8`. The ring measured 4.12:1 as a link on a pending row and 4.39:1 in the 12 px Human badge.
- **`hover`:** black 5% rather than RealTimeX's 10%. At 10%, a link on a hovered pending row fell to 3.3:1, and muted text to 4.36:1.

Every light text pair is now 4.65:1 or more. Dark mode keeps RealTimeX's values, and every dark pair already passed.

## Meanings

| State                                          | Colour                  | Where                                                                                                              |
| ---------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Waiting for a decision                         | warning                 | Pending badge, a pending row in the list, the "waiting" link on Home                                               |
| Approved, posted                               | success                 | Approved, Posted and Partly posted badges; "Recorded" after deciding; integrity verified; bank balances that match |
| Rejected, stale, invalid, unbalanced, an error | danger                  | Badges, the unbalanced alerts and totals, a cancel request, failed loads                                           |
| Neutral information                            | info                    | "The agent posts it next", a draft document, a new UI version                                                      |
| Superseded, cancelled                          | neutral (default badge) | Badges                                                                                                             |

## Notices

A message that asks something of the owner has one of three levels. `Notice` picks the level and `Alert` stays the box.

- **Stop** (`level="stop"`): the owner can't go on, or data is at risk. It leads the page, directly under the page's header, with the one action that fixes it. **At most one stop per page.** Alert's error tone, announced.
- **Attention** (`level="attention"`): something to do soon. It sits at the item it concerns, in its card or section, never at the top of the page. Alert's warn tone, announced.
- **Note** (`level="note"`): a fact that explains what is shown, beside it. One muted line with the info icon and no box. Plain text, not announced.

Each takes one action (the `action` slot): a link or a button. A result the owner didn't ask about ("Posted 3 of 3") is still an `Alert` in the `ok` or `info` tone.

## Icons

Icons are Phosphor Icons 2.1.1, regular weight, the set RealTimeX uses (MIT License; the notice is in `NOTICE`). An icon always sits beside a word and is hidden from screen readers: one per menu section, Menu's three lines (`list`) and Hide menu's sidebar (`sidebar-simple`), plus a few for states and actions.

- **The one set of icons without words: the theme switch.** It is three icons in a row (`monitor`, `sun`, `moon`) beside the word Theme. Each is a radio button that says its choice (Like this device, Light, Dark) as its tooltip and to screen readers.

- `Icon` takes Phosphor's name (`name="house"`). The older names `spinner` (circle-notch), `agent` (robot) and `calendar` (calendar-blank) still work.
- No icon package is installed. `ui/src/components/ui/icons/phosphor.ts` holds the path data of the icons Pacioli uses, with Phosphor's MIT notice.
- To add an icon, add its Phosphor name to `NAMES` in `ui/scripts/icons.mjs` and run `node ui/scripts/icons.mjs <dir>`, where `<dir>` is `@phosphor-icons/core` 2.1.1 unpacked (`npm pack @phosphor-icons/core@2.1.1`). It's run by hand, never in CI; the tests check that every name in use is there.

## Roles

RealTimeX's design has no role colours. Pacioli adds two, built from RealTimeX's values (see Gaps), and keeps them apart from the state colours. Role says who acts; state says what happened.

- **Human:** the accent (`role-human-*`), drawn from RealTimeX's accent ring and accent tint (in light, the darker `#075f86`, as for links). The badge has a solid border and a person icon: "Human: Demo Approver".
- **Machine (Delegate or agent):** violet (`role-agent-*`), drawn from RealTimeX's purple (`#7c3aed` in light; in dark, mixed with white so it reads on the dark surface).
  - A **Delegate** decision is a violet badge with a **dashed** border and a shield icon. It differs from a Human decision by colour, border and icon, not by the word alone.
  - **The agent's words** (the reason it gave when it created a journal entry) are italic violet text under the facts, with a violet rule on the left, titled as the agent's. They are cut to two lines until the document is opened; opening it shows the reason in full, and a screen reader always reads all of it.

## Components

All are in `ui/src/components/ui/`. They write their own CSS from the tokens.

| Component                                              | Use it for                                                                                                                 | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                                               | Every action                                                                                                               | Variants: `primary` (default), `destructive` (Reject), `outline` (secondary actions), `secondary`, `ghost` (sign-out), `link`. Sizes: `default` 40 px, `sm` 36, `lg` 44, `icon`. `loading` disables it and shows a spinner. `to` makes a router link that looks like a button.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `Badge`                                                | A state or a role in a line                                                                                                | Variants: `default`, `outline`, `info`, `success`, `warning`, `danger`, `human`, `agent`; `dashed`. `StatusBadge` and `DeciderLabel` build on it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `Alert`                                                | A message about the page                                                                                                   | Tones: `error`, `warn` (announced, `role=alert`), `info`, `ok` (`role=status`), each with its icon.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `Notice`                                               | A message that asks something of the owner, at its level                                                                   | `level`: `stop`, `attention` or `note` (Notices, above), a bold `title`, and the `action` slot for the one link or button. Built on Alert.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `Card`                                                 | A section of a page                                                                                                        | `as` renders a form, a div or a router link. Padding is the caller's (`p-4 sm:p-6`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PageHeader`                                           | A page's title, at the top of every page                                                                                   | One `h1` (focus lands there after navigation), a one-line intro, a link back to where the page was opened from or its list, a status beside the title, and the actions (Print, CSV, then the primary) on the right, wrapping below the title when there isn't room; one action alone (one control shown, whatever wraps it) stays beside the title below 640 px, at its own width, with the intro under both. The back link steps back in the history when it goes to the page before (never a new page), and moves focus to the title if the page stays on screen. No words of its own. `testDesign` lists the pages that still write their own `h1` (G3 migrations); the list only shrinks. |
| `FilterBar`                                            | A list's filters                                                                                                           | The page's own controls in the slot (PeriodPicker, a search Input, Selects). One row that wraps; below 640 px a Filters button, with how many are set, opens them in place (`aria-expanded`). Clear filters shows only while one is set (`active`) and emits `clear`. `expanded` opens them below 640 px while a filter is the way out (an empty period: the statement, the general ledger); it never closes them or moves focus.                                                                                                                                                                                                                                                             |
| `Pager`                                                | A long list's count line and its pages                                                                                     | The page's count sentence in the `count` slot, then the range; Previous and Next are links that keep the other query values (`?page=`: junk or past the end is page 1), disabled at either end. One page: the sentence only. The page pages its own rows (`pageOf`, `pageRows` in `lib/paging.ts`, 25 a page).                                                                                                                                                                                                                                                                                                                                                                                |
| `StateBlock`                                           | A part of a page that loads: loading, empty, failed or ready                                                               | `state` picks one: Skeleton (`rows`, the region `aria-busy`), EmptyState (`empty`, `empty-description`, `empty-action` slots), a danger Alert with what failed (`error`) and Try again (`@retry`, which returns its read's promise), or the default slot. When loading ends it says "Loaded" politely, once; a failure says itself, and the polite line says "Didn't load", never "Loaded" (also for a re-read that fails without loading). After Try again, focus goes to the page's title, or to what loaded with `retry-focus="block"` (a part of a page), or stays with the page (`"none"`); if it fails again, to the new Try again.                                                     |
| `SettingsRow`                                          | One setting: its name, what it is now, what it does, and what the owner can do with it                                     | `kind`: `change` (Change gives way to the open row: the page's field in the slot, one required reason, Save and Cancel; Save emits `save` with the reason, the page sets `saving`, then `error` or `saved`), `agent` ("Set by your agent"), `fixed` ("Fixed", `why`) or `open` (a register's summary, Open). Focus: the first field on open (`focusChecked`, a radio group's name: its checked choice), Change after. `fieldError`: a refusal said at its field keeps the row open (no box, no Saved, the reason kept); the next good save closes it. The `body` slot: an `open` row's forms when it has no page yet.                                                                         |
| `SettingsGroup`                                        | A group of settings: a heading, then a card of rows                                                                        | One row open at a time: another closes an unchanged row; a row with edits says "Save or cancel this change first". A page that calls `provideSettingsRows()` (`lib/settingsRows.ts`) keeps it to one across its groups.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `NeedsYouCard`                                         | One thing that needs the owner, on Home                                                                                    | An `icon`, a `title`, one `figure` (or date) in the figure size with its `unit`, a `detail` line, and one action (`action`, `to`): the card's only link, named with the title ("Review it: 1 approval waiting"). The card is not a link. `tone="attention"`: a date passed or near (a warn edge; the words say it too).                                                                                                                                                                                                                                                                                                                                                                       |
| `NeedsYou`                                             | Home's first part: what waits for the owner                                                                                | The heading "Needs you", then up to four `items` (NeedsYouCard's props), most urgent first; a fifth is left out. Two a row from 640 px of content (2×2 at 1280), one below. Nothing waiting: one line, "Nothing needs you right now.", and no empty grid.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `StatusBand`                                           | Where the books are, under Needs you                                                                                       | Up to four `items`: icon, label, value and a small `note` (books closed to, bank reconciled to, next filing, your agent's last post). `warn`: the warning icon and its line in the warn colour; a normal fact is never red or amber. Four a row from 960 px of content, two from 480, one on a phone.                                                                                                                                                                                                                                                                                                                                                                                         |
| `Dialog`                                               | A modal question                                                                                                           | It moves focus inside (the `autofocus` control, else the box). Tab stays inside and the page behind is inert. Closing returns focus to the opener. `dismissal="quick"` closes on Esc or a click outside; `"explicit"` closes only through its buttons. The decide confirmation is explicit. `wide` gives a document room (the #11 confirmation shows the stored content).                                                                                                                                                                                                                                                                                                                     |
| `Input`, `Textarea`, `Label`, `HelpText`, `FieldError` | Form fields                                                                                                                | Tie each label with `for` and each hint with `aria-describedby`. `FieldError` is announced. `Input` and `Textarea` expose `focus()`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `Select`                                               | Small header choices (language, theme)                                                                                     | A native `<select>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `Tabs`                                                 | One choice of what a region shows: approvals by status, bank lines by status, trial balance format, VAT sales or purchases | A tablist: only the chosen tab is in the Tab order, and Left/Right, Home and End move and choose. The region is the `tabpanel`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `EmptyState`                                           | Nothing to show                                                                                                            | Compact by default. The `action` slot puts the thing to do under it (G3).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `Skeleton`                                             | Loading                                                                                                                    | Grey blocks plus one "Loading…" status for screen readers. The pulse stops under `prefers-reduced-motion`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `Icon`                                                 | Beside a word, never alone                                                                                                 | A Phosphor icon, regular weight (Icons, below), 1rem unless sized; hidden from screen readers. `spinner` turns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## Gallery

The Pacioli design gallery (`ui/gallery/`, #77) draws the real components from `ui/src/components` with sample data, so a prototype matches the app. It uses the app's own styles, never a second copy.

- **Build it and open it:** `yarn gallery:build` writes static files to `ui/gallery/dist` (not committed). Then `yarn gallery:preview` serves them to this computer only (127.0.0.1, port 7468, or `--port <n>`; `--port 0` takes a free one) and prints the address to open. Opening `index.html` as a file gives a blank page: the browser refuses its script from `file://`. The preview is a small server on Node's `http` (`ui/gallery/preview.mjs`), read-only, serving the build's own files and nothing else. The assets are relative, so the same files also work under any path: `--base /pacioli/` serves them where GitHub Pages does. `yarn gallery:typecheck` checks the gallery with the UI's types.
- **Published:** on GitHub Pages, at `https://therealtimex.github.io/pacioli/`. The workflow `.github/workflows/gallery-pages.yml` runs on a push to master that touches the UI: it builds the gallery, checks the built folder (`node ui/gallery/check.cjs ui/gallery/dist`) and publishes that folder only. The check refuses a fetch or other network call, an `/api/` address, an Authorization header, a token-shaped string, a local path, a local address, and any host but GitHub (the repository's links) and `www.w3.org` (SVG's namespace). It needs no secret.
- **The review bar:** the page (a component), the scenario (one state, or all of them), the theme and the width (1920, 1280, 1024 with the sidebar open, 560, 390). The page draws in an iframe at that width, so the app's media queries apply. At 1024 the frame also draws the sidebar, as a 256 px band, and puts the page in a 768 px `content` container, so the `@container content` rules (the ledger's cards) apply as in the app. At the other widths the sidebar is hidden and the container is the whole frame. **Layout** shows every state stacked, each with its label, or one state with the strip of its states above it (`strip=1` in the address); a Screen is always shown one at a time (Prototyping in the design gallery, below). The address keeps the choice: a review can link straight to `#page=button&scenario=focus&theme=dark&width=390`. The bar takes its own height and the frame the rest of the window, so the page doesn't scroll as well as the frame (with under 16rem left, the frame stays 16rem and the page scrolls).
- **Focus states:** one page can focus one element only, so under All states a focus state looks like its default. Each one links "Show this state alone", which opens the review bar on it with its focus ring, as a modal dialog's link does.
- **No server, no token:** the gallery calls no API, stores nothing and holds no token. A component that calls the server draws as it is, answered from sample data (below). The sample company is Larkspur Coffee Roasters (sample), USD, in `ui/gallery/sample/`: synthetic only, and pure data (only `import type`).
- **The sample data is a contract:** it is typed with the view API's own types (`agent-tools/viewTypes.ts`, types only, and the UI's `lib/views.ts`), so a change of shape fails `yarn gallery:typecheck`. `testApprovalUi` also compares its keys with the suite's server.

**The rule: a new component lands with its gallery entry, its states and its sample data, in the same change.**

- **An entry** is `ui/gallery/entries/<the component's path>.ts` (for `ui/src/components/ui/Button.vue`, `entries/ui/Button.ts`). It names its `source`, imports the component and lists its states. The gallery finds every entry by itself.
- **A pattern** (#77 G2) is how the app uses its shared classes and helpers, not one component: `ui/gallery/entries/patterns/<name>.ts`, group Patterns, its `source` the real file under `ui/src` (`styles.css`, `lib/format.ts`). It uses the real classes and helpers, never a copy, and shows the same states.
- **Who is signed in:** the shell's and the till's components read the app's session. A state sets a sample sign-in in memory (`ui/gallery/as.ts`, nothing stored); one page draws one session, so a state that signs in someone other than its entry's default is shown `alone`. The gallery's router has the app's routes by path and name (`ui/gallery/routes.ts`, checked against `router.ts`), with no page behind them.
- **A base component** (`components/ui/`) shows default, focus, disabled, loading, error and long text, or says in `notApplicable` why it can't. "Long" is the longest a real page puts there: a sentence that wraps, and one unbroken word that must not push the page sideways at 390 px.
- **A state with `focus`** names the element that has focus when it starts. A modal dialog is shown `alone`.
- **An error state** says what went wrong in the person's words, never a code (the headless pass checks it).
- **A component that calls the server** (G3 S10c) draws unchanged. The gallery's build alone puts `ui/gallery/sampleApi.ts` where `lib/useApi` is (`ui/gallery/swaps.json`; the app's build never reads it). A state wraps its drawing in `answered(answers, render)`:
  - `answers` is keyed by the api's own method names (`decide`, `setApprovalSettings`, `view`…), so each answer has that method's real result type;
  - an answer is the result, `refused(status, code, words, details)` (a refusal as the server sends it: pick one the component says in words), `WAITING` (it never answers: loading), or a function of the call's own arguments (a save that returns what was sent);
  - a call the state didn't answer fails with `GALLERY_NO_ANSWER`, which the page shows, so the gap is plain (the headless pass refuses a code on an error state);
  - each state's calls get its own answers, also under All states: a call made as the component sets up or mounts, or from a click or a key inside the state. A dialog moved to the page's end gets the state drawn last, so a state with an open dialog is `alone`;
  - nothing signs out or changes page: a refused sign-in is said in its words.
- **Prototypes** (Screens and proposed components) have their own rules: Prototyping in the design gallery, below.
- **The checks:**
  - `ui/tests/testDesign.spec.ts`: every component has an entry with its states (components from before the gallery are listed with the round they're due in, and that list only shrinks); where Screens and proposed components live and what they may import; sample data is pure data; no storage or fetch in the gallery.
  - `ui/tests/testGallery.spec.ts`: the build passes `check.cjs` (the workflow's own check); the headless pass draws every page and scenario in Chromium at the five widths, light and dark, with no sideways scroll (of the page, of any box inside it, or of a dialog's text past the window), no console error, and focus where the scenario says. `yarn gallery:preview` serves that pass, and once more under `/pacioli/` as Pages does.

## Prototyping in the design gallery

Pacioli's prototypes are made in the design gallery, from the app's own components. No prototype files come from anywhere else. There are two kinds:

- **A Screen** (`ui/gallery/screens/<Name>.vue`, group Screens) is a whole page made of real components, in the app's real shell. Make one to show a page before it changes: its list, its filters on a phone, its empty, loading and failed states. Or make one to show how parts that exist fit together.
- **A proposed component** (`ui/gallery/proposed/<Name>.vue`, group Proposed) is one the app doesn't have yet. Make one only when a Screen needs a part that no real component gives.

**The rules:**

- **Real parts first.** A Screen uses the app's components that have a gallery entry, `lib/` helpers and sample data. It uses a proposed component only through that component's own file. It never uses an app page.
- **Base parts and tokens only.** A proposed component imports Vue and the base components (`ui/src/components/ui`) and nothing else, and styles with the tokens above.
- **Synthetic data.** Sample data lives in `ui/gallery/sample/`: made up, each name marked "(sample)", typed with the app's own view types where it can be. A state signs in with a sample sign-in (`ui/gallery/as.ts`). The default is the US sample company (USD). `SIGNED_IN.vnOwner` is the Vietnamese one (VND), and `companyView` sets any other.
- **No network.** Nothing in the gallery calls a server. A Screen may draw a real component that calls the server, through that component's own entry: the gallery answers it from sample data (`answered`, Gallery above). The Screen's own code, and the helpers it imports, never call the server: `testDesign` refuses a Screen, a proposed component or their entries that import the API client or what wraps it. `check.cjs` refuses any fetch, `/api/` address or Authorization header that reaches the build.
- **Nothing pretends to ship.** Nothing in `ui/src` imports the gallery. When a proposed component is built for real, it moves to `ui/src/components/` and its gallery entry moves with it, to the entry for its new path. The Screens that used it then use the real one.

**How to make one:**

1. Write the Screen: the page's `<main>` with its parts, and a prop for the states it shows.
2. Write its entry, `ui/gallery/entries/screens/<Name>.ts`: group Screens, `source: 'screens/<Name>.vue'`, and its states. Each state draws the Screen with `inShell` (`ui/gallery/screenShell.ts`): the app's shell, a sample sign-in and the page's own address. Like every entry, it shows default, focus, disabled, loading, error and long text, or says in `notApplicable` why not.
3. A proposed component gets `ui/gallery/entries/proposed/<Name>.ts` (group Proposed, `source: 'proposed/<Name>.vue'`) with the same states as a base component.

The first Screen is the decided approvals list (`ui/gallery/screens/ApprovalsDecided.vue`, its entry and `sample/decided.ts`). To show a page, start from its template (Page templates, below).

**Sample data for what Pacioli can't read yet.** A Screen may show a part the app has no source for, so the design can be judged whole, if its entry's about says so and says when the real page shows it. Home's Screen (`screens/HomePage.vue`, G3 S8) shows the next filing (a Needs you card and a band item) from sample data: Pacioli has no due-date source for returns yet, so the real Home shows them only once one exists. Until then it leaves them out.

**How it shows:** a Screen is shown one state at a time, edge to edge, under a strip that links each of its states. Its shell has the app's real sidebar from 1024 px, so the gallery's sidebar band is left out.

**Build and check:** `yarn gallery:build`, then `node ui/gallery/check.cjs ui/gallery/dist`, as the Pages workflow does. Look at it with `yarn gallery:preview`. `testDesign` checks where each prototype lives and what it imports. `testGallery` draws every state at every width, in light and dark.

## Page templates

G3's Screens are Pacioli's page templates. Each is a whole page in the real shell, made of the real parts, with its states. A page that moves to the design copies its template's structure and keeps its own content and words. Open the template in the gallery (group Screens, `ui/gallery/screens/`) before changing a page, and compare the page with it at each width.

| Template | Screen                                   | For                                | From the top                                                                                                                                                                                                                                                                                                                                                     | Width                                                                       |
| -------- | ---------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| List     | `ApprovalsDecided.vue`                   | A list of documents or records     | `PageHeader` (title, the primary action, then Refresh), `Tabs` if the list has views, `FilterBar`, the rows (Card links, or a table with its card classes), `Pager` (a count sentence, 25 a page, `?page=`), all inside `StateBlock`                                                                                                                             | 72 rem; full for a wide table                                               |
| Document | `DocumentPage.vue`                       | One document, an approval, a batch | `PageHeader` (type and number from the address, so it shows while loading; status; back to where it was opened; Print), `StateBlock`, then `ReviewLayout fit="content"`: what it says (`DocumentContent` in a Card), its payments, what it posted; beside it from 960 px of content, after it below: History, or the decision with Approve as the primary action | 72 rem                                                                      |
| Report   | `ReportPage.vue`                         | A statement or a ledger            | `PageHeader` (name, back to Reports, Download CSV). A statement: `StatementBar`, then the statement in its named, focusable box; each figure opens its ledger (`fig-link`). A ledger: `FilterBar` (period, account, party), its lines, 50 a page with `Pager`, each page brought and carried forward. Both inside `StateBlock`                                   | A statement 48 rem (full with more than four figure columns); a ledger full |
| Settings | `SettingsPage.vue`                       | Settings                           | `PageHeader`, then a `SettingsGroup` of `SettingsRow`s per topic, one row open at a time (`provideSettingsRows()`)                                                                                                                                                                                                                                               | 48 rem                                                                      |
| Section  | `ReportsSection.vue`, `ListsSection.vue` | A menu section's own page          | `SectionPage`: the section's links under short headings, from `lib/nav`                                                                                                                                                                                                                                                                                          | 72 rem                                                                      |
| Home     | `HomePage.vue`                           | Home                               | `PageHeader`, `NeedsYou`, `StatusBand`, then the year so far (`ChartSvg`)                                                                                                                                                                                                                                                                                        | 72 rem                                                                      |

**What the templates settle:**

- **A statement stays a table at every width** while it has up to four figure columns (`tbl tbl-statement tbl-sticky`, no card classes). The period is said once, in the bar and the column heading, never on every row. Below 640 px the account column stays in view while the figures scroll inside the statement's box; with a comparison, the account column and the cell padding are narrower below 480 px, so both figures fit at 390. A statement with more columns (by month, by cost centre) keeps its cards up to 639 px (Widths).
- **An empty period says so** (`StateBlock` empty: "Nothing posted from … to …"), never a table of zeros.
- **A ledger pages by 50.** Each page starts with Brought forward and ends with Carried forward, and a new filter starts again at page 1.
- **A new period starts a paged list at page 1** (task gp2): PeriodPicker drops `?page=` in the same step (it replaces the address), so no page watcher drops it later: Back goes to the address before, its period and its page, never page 1 of it. Only Previous and Next move focus to the list; a new period, tab, filter or search leaves it where it is.
- **A running balance only within an account.** Across all accounts each document nets to zero, so the balance column, Brought forward and Carried forward show once an account or a group is chosen. Unfiltered, the ledger lists the lines with their debit and credit. Today's General ledger shows the balance unfiltered too; area 3 changes that.
- **A document's title comes from its address** (type and number), so the header shows while the rest loads. Its back link goes where it was opened from: the ledger, the list, Approvals.
- **The side panel follows the content's width** (`fit="content"`): History or the decision sits beside the document only from 960 px of content, so at 1024 px with the sidebar open the document keeps its width.
- **Print, Download CSV and the decision are the real parts** (G3 S10c): the Document Screen's PrintButton and DecidePanel answer from sample data through their entry (`answered`), and deciding there shows the decided document with focus on its line; the Report Screen's CsvButton saves a CSV of what it shows. The real statement pages have no Print, so neither has the Report Screen.

**Moving a page to its template** (one area at a time, with a design review of the area before and after):

1. Find its template and open the Screen at 1280, 1024 with the sidebar, 560 and 390.
2. Title: `PageHeader` (title, a one-line intro only if it adds something, back to its list, status, actions: Print and CSV, then the primary). Take the page off `OWN_H1` in `testDesign` in the same change.
3. Notices at their level (Notices, above): at most one stop under the header; an attention at its item; a note as a muted line.
4. Loading, empty and failed in `StateBlock`; nothing renders blank. Its `@retry` is the page's load (StateBlock moves focus afterwards); a part of a page, such as a list under a `FilterBar`, sets `retry-focus="block"`.
5. A list or a ledger: `FilterBar` and `Pager` (25 a page, a ledger 50), the count sentence in Pager's `count` slot.
6. Tables with the shared classes (Widths); a box that scrolls is named and focusable. Headline amounts in the figure size (`text-figure font-semibold tnum`).
7. Its width in `PAGE_WIDTHS` (`lib/nav.ts`) as the table says. The document page moves from 56 to 72 rem.
8. New owner-visible words in en and vi (and pl where the UI has it).
9. Check its states against the Screen in both themes and both languages, then `testDesign`, `testGallery` and the page's own tests.

**The page areas, in migration order** (the 81 pages that still write their own `h1`):

| #   | Area                                   | Template                                                                                          | Pages                                                                                                                                                                                                                                                                                                                               |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Approvals and documents (9)            | Document; List for ApprovalList; a form (`PageHeader` and the form, 48 rem) for the two New pages | ApprovalList, ApprovalDetail, BatchDetail, DocumentPage, QuoteDetail, OrderDetail, EInvoice, NewInvoice, NewJournalEntry                                                                                                                                                                                                            |
| 2   | Sales and purchases lists, Overdue (7) | List; Report for PartyStatement; Document for LeadDetail                                          | Quotes, Orders, EInvoices, Overdue, PartyStatement, Contacts, LeadDetail                                                                                                                                                                                                                                                            |
| 3   | Reports (26)                           | Report                                                                                            | ProfitAndLoss, BalanceSheet, CashFlow, ChangesInEquity, TrialBalance, GeneralLedger, Ledger, AccountingBooks, Budgets, ProjectComparison, Vat, VatReturn, GstRegister, GstF5Return, PitReturn, CitQuarters, CitReturn, PayrollTaxes, StatutoryForms, ScheduleC, Form1120, Form1120S, Form1065, Household, Donors, DonorRestrictions |
| 4   | Bank and Till (7)                      | List; the till's sell screen keeps its own layout                                                 | Bank, CardClearing, Till, TillClose, TillSession, TillSessions, Cashiers                                                                                                                                                                                                                                                            |
| 5   | Settings (6)                           | Settings; SignIn and SetupCompany are centred forms                                               | Settings, Credentials, AgentKey, Companies, SetupCompany, SignIn                                                                                                                                                                                                                                                                    |
| 6   | Home (1)                               | Home                                                                                              | Home                                                                                                                                                                                                                                                                                                                                |
| 7   | Lists and Agent activity (17)          | List; Report for UnitLedger, DelinquentUnits and IncomeDistribution                               | Assessments, CoopMembers, CsvImports, CustomerLoyalty, DelinquentUnits, Dimensions, GroupAccounts, IncomeDistribution, Loyalty, MemberBusiness, PriceListDetail, PricesUnits, Pricing, TaxTemplates, UnitLedger, Units; and Activity                                                                                                |
| 8   | Stock and Month end (8)                | Report for stock; List for Month end's pages                                                      | StockBalance, StockLedger, StockTie, StockTrace, ReceivedNotBilled, MonthEnd, FixedAssets, Schedules                                                                                                                                                                                                                                |

Areas 1 to 6 are the order in the G3 plan; 7 and 8 come after. Reports, Lists and Foundation are on `PageHeader` already, and Detail only chooses between ApprovalDetail and BatchDetail.

## Dark and light

- **Default:** follow the device (`prefers-color-scheme`). `theme.css` holds the light values on `:root` and the dark values under the media query.
- **The Human's choice:** the theme switch in the account menu (three icons: Like this device, Light, Dark) sets `data-theme` on `<html>`. It keeps the choice in `localStorage` under `pacioli.ui.theme`, with the value `light` or `dark` only (`ui/src/lib/theme.ts`). The approver token stays in `sessionStorage` only, as before.
- **RealTimeX itself:** the host tells a Local App's page nothing about its theme (checked for Spike 07: no query parameter, message, header or injected script). Its Local App views also do not set the page's colour scheme. So the panel follows the operating system unless the Human picks here (see Gaps).

## Widths

Check every page at these widths:

- **A wide window, 1920 px** (or 1440 px with the sidebar hidden): nothing is stretched past its page's width, and there's no centred empty band.
- **1280 px:** desktop. Tables in full. The approvals inbox is a list of rows at every width (task 70).
- **1024 px with the sidebar open:** about 720 px of content. Side-by-side layouts (the decision panel, the till's pay box) stack here, because they follow the content's width, not the window's (a container query on the content). Here:

  - In the approvals inbox's rows, dates, the time asked, the request's id and a decider's id wrap only between words, never inside one ("APR-0007" and "delegate:spend-policy-v1" stay whole). Check it in both themes: dark's font is the wider.
  - The general ledger is cards too. It is a table from 52 rem of content, where a row's document wraps between its type and its number.
  - **The VAT invoice list** (Vat) is cards while the content is under 52 rem too (`tbl-cards-content`, task gp2): with real series and numbers, tax codes and names, its VAT column was cut inside its box from 640 to about 750 px and beside the sidebar. Its box hugs from 52 rem (`box-hug-content`).
  - The trial balance fits as a table: a long account name wraps at its spaces.

  Check fits in both themes: light uses the system font and dark uses Plus Jakarta Sans, so the same table differs in width by up to about 20 px.

- **560 px:** the RealTimeX Local App panel.
  - Bank accounts become cards. The approvals inbox keeps its rows; their parts wrap.
  - A document's lines (on the review page and the document page) and the document page's ledger are cards up to 639 px (`tbl-cards-wide`; #71). The bank statement, an invoice's items and taxes, and a payment's references keep their tables and fit the panel: long names wrap in their cells.
  - **A ledger with foreign columns** (currency, foreign amount, rate) is too wide for the panel as a table, so it is cards up to 639 px (`tbl-cards-wide`). So is the approver action log.
  - **A draft form's lines** (#11) are stacked, labelled fields in a bordered box up to 639 px, and one row of fields from 640 px.
  - **The financial statements** (profit and loss, balance sheet, general ledger) are cards up to 639 px too (`tbl-cards-wide`). Each figure is labelled with its column: the period, or the comparison's period. The Report template changes this for a statement with up to four figure columns: a table at every width, the period said once (Page templates). The Reports area moves the statements to it.
  - **Month end, quotes, prices and units** (v0.3) use the same patterns: the quote list, a quote's lines, the unreconciled bank lines and the lock history are cards up to 639 px (`tbl-cards-wide`); price lists, rates and units are cards below 480 px (`tbl-cards`). A bank line's description wraps anywhere (`cell-text`).
- **Wide reports:** a profit and loss by month for a whole year, with a comparison, has 26 figure columns and cannot fit 1280 px. It is the one table that scrolls sideways, inside its own box: the box can take focus (so the keyboard scrolls it), and from 640 px the account column stays in place (`tbl-sticky`): the first header row's first cell, each row's and the footer's, with a 1 px edge on its right. A second header row's first cell (Debit, Budget, a period) scrolls with its figures. The page itself never scrolls sideways. Every statement's box is focusable and named (#71): a region labelled with the statement ("Profit & loss: scrolls sideways when wider than the page"), or the tab panel its tab names (the trial balance, budgets).
- **The navigation** (#71) is a left sidebar from 1024 px, 16 rem wide:

  - Pacioli and the company at the top, then Home and Approvals, with how many requests wait for a decision beside Approvals (none shown at 0, or when the count can't be read). It is read again after each page change, and at once after an approval, a rejection, a post, a request for approval or a till's closing made in the app. The number is hidden from screen readers, which hear "3 waiting" instead;
  - then three groups: Trading (Sales, Purchases, Till, Bank, Stock), Books (Reports, Month end) and Manage (Lists, Agent activity, Settings, Companies). Each item has its icon (Icons, above), before its name;
  - Sales holds quotes, orders and New sales invoice; Purchases, purchase orders and New purchase invoice. Orders are one page for both sides (`?side=purchase`), and an order's own page opens the section of its side. So does a document's page: a sales invoice, quote or order opens Sales, a purchase invoice or order Purchases (its pages under it, none current); other documents open none. Cost centres are a column of the profit and loss (Reports), and their list stays in Lists. Every older address opens the same page;
  - a section's pages show under it while one of them is open. The open section is bold, without the fill: only the current page looks selected;
  - **Reports and Lists** (G3 S6) open a page of their own (`/reports`, `/lists`; `SectionPage`) that lists their pages under short headings, each by its menu name with one line on what it shows, exactly the links the menu listed for this company and sign-in (`lib/nav`'s filters). Nothing shows under them in the menu, and they are the current item on their page and on each page they list (`aria-current="true"` there, `page` on their own page);
  - at the foot, the account (name and role) opens the theme, the language and Sign out;
  - **Hide menu** (with its sidebar icon) gives the page the full width and is remembered on the device; Menu in the bar brings the sidebar back.

  Below 1024 px, one row: Menu (with the waiting count) · Pacioli · company. Menu opens the same list as a modal panel from the left:

  - focus starts on the current page's item (or its section's, Reports or Lists), and the page behind doesn't scroll;
  - Escape, Close or the backdrop give focus back to Menu;
  - choosing a page moves focus to its heading.

  A cashier has no menu: the till only, with the account in the bar. On a phone, the company gives way before the name: at a shared till, the name says who is signed in. Why 1024 and not 768: statements and ledgers need the width.

- **A statutory form's trace** opens under its line, in the table at 640 px and up and as one more card below: per column, the term in words (which accounts, what is measured, which side, by party), then each account (and party) with its amount, the formula, or the statement figure. Every line opens it, a line without figures too: its mapping is what a reviewer checks.
- **390 px:** phone. Every table of lines is one card per line (`tbl-cards`). Each card shows the first column, then every other fact labelled, with only empty cells left out. Nothing is cut or hidden behind a tap, screen readers still get a table, and the page never scrolls sideways.

**Page widths** (#71). The frame is full width: content starts at the left of the main area, next to the sidebar, with the usual padding. There's no centred column, so nothing moves sideways when the sidebar is hidden or shown, beyond the sidebar's own width. Each page has a width of its own, set per route (`PAGE_WIDTHS` in `ui/src/lib/nav.ts`), left-aligned:

- **Full width:**
  - the profit and loss, balance sheet, cash flow and changes in equity. With up to four figure columns (the P&L as one total or against last year, the balance sheet, a cash flow as one column) AppShell gives the page 48 rem, filters and all; with more (by month, by cost centre) it is full. The balance sheet stays `full` for that reason, not 72 (ga3);
  - the statements by fund (an association's balance sheet and P&L, `FundStatement`) follow the same rule: 48 rem up to four figure columns (two funds and Total today), full width from five, the box hugging its table. No cap of their own (Product/UX gp1 Q1);
  - the general ledger, an account's ledger and the accounting books;
  - the other wide reports: VAT and its return, GST (the register and the F5 return), PIT and CIT (the quarters and the return), payroll taxes, statutory forms, budgets, project comparison, the stock ledger, delinquent units (nine columns) and income distribution (four money columns with their basis);
  - the till: more columns of item buttons, with the pay box about 20 rem on the right.
- **72 rem:**
  - review and decide, including the decision panel (it goes below the documents under about 60 rem of content), and Approvals (until #70's slimmer list, then 56);
  - a document's page (the Document template: a document, an e-invoice, a quote, an order, a lead), with its History beside it from 960 px of content;
  - Home, and the Reports and Lists section pages;
  - the lists: quotes and orders (their tables are about 350 px: full width only stretched their intro lines, ga2), e-invoices, contacts, a party's statement, Overdue, and the other lists and registers;
  - the trial balance, Schedule C and Forms 1120, 1120-S and 1065;
  - Companies, whose table has each company's workspace and refusals beside its buttons (lead r113).
- **56 rem:** one record: a price list, a customer's loyalty, and card clearing (a summary, a short table and the payout form).
- **48 rem:** forms, settings and month end. Sign-in and creating the company are centred at their width: they stand alone, with nothing beside them.

**Tables are as wide as their columns,** not stretched across the page (`.tbl`). A statement with up to four figure columns (the P&L as one total or against last year, the balance sheet, cash flow) is capped at 48 rem (`tbl-statement`), so each figure stays near its line.

From 640 px, the box around a table is as wide as the table, never wider than the page, so there's no empty band to the right of the figures. This applies to a statement, the trial balance, Home's bank accounts, and the general ledger while it is a table (`box-hug`, `box-hug-content`). A `box-hug-content` or `box-hug` box around a table that is cards up to 767 px (`tbl-cards-md`: a party's statement and its ageing; a statutory form with four figure columns, V05, V10, V11, V13, task gp2) hugs from 768 px, where the table stops being cards.

## Scrollbars

- **Thin everywhere, as RealTimeX:** every element has `scrollbar-width: thin`, with a faint thumb (`--color-scrollbar`, the text colour at 26%, as RealTimeX) on no track (`styles.css`). Where the system hides scrollbars until you scroll (a Mac with only a trackpad), it still does: the style doesn't change that.
- **What scrolls down hides its scrollbar until it's needed** (the Human, 12-13):
  - **The page's own** shows only while the page scrolls, and for a second after (`lib/scrollReveal.ts` marks `<html>` with `data-scrolling`). The pointer is always over the page, so hovering can't be the sign.
  - **A vertical scroll area** shows its scrollbar while the pointer is over it, while focus is in it, or while it scrolls. It has the class `scroll-reveal`: the sidebar, the Menu panel, a dialog's body, a document's side panel (`ReviewLayout`), the till's search results and a list in a box. Give the class to any new box that scrolls down. Its space stays, so nothing moves when the scrollbar shows.
- **A table that scrolls sideways keeps its scrollbar:** nobody expects a table to go on to the right, so the scrollbar is the only sign that a column such as Balance is off to the side. Don't hide it.

## Charts

Home's charts (#26) for the fiscal year so far, drawn as SVG by `ui/src/components/ChartSvg.vue`, with no chart library:

- **Income and expenses by month, and net profit by month**, from the profit and loss view (monthly). They show the view's own totals.
- **Cash at each month end**, from each bank account's ledger view. Each figure is the view's running balance on the last line by that day; the total adds them exactly.
- **Colours:** `--color-chart-1` to `--color-chart-3` in `theme.css`, each at 3:1 or more on `surface` and `surface-subtle` in both modes (`testDesign` checks). No colour carries meaning alone: expenses are hatched as well as orange, the legend names each series, and net profit is above or below the zero line.
- **Losses in red** (G3 S8): a series with `lossTone: 'danger'` draws a bar below zero in `--color-status-danger-fg` instead of its tone, so a month with a loss on net profit by month is red, never green, and still below the line. The hint under the title says so ("Below it, in red: loss"), and the table lists every month's figure.
- **The numbers:** each chart's figures are in a table under it, behind "Show the figures" (a `<details>`, so the keyboard opens it), and labelled cards below 480 px. Each bar and point has its figure as a tooltip. The SVG is an image named by the figure's caption.
- **Load order:** Home starts the charts only after the company, the approvals waiting and the bank have answered. Approvals stay first on the page.

## Review checklist

Run it for each page and each state that applies:

1. **States:**
   - default;
   - loading (skeleton);
   - empty (empty state);
   - error (a danger alert that says what failed);
   - long content: long party names, long agent reasons, long bank descriptions.
2. **Dark and Light:** every state in both, at 1920, 1280, 1024 (sidebar open), 560 and 390 px. Nothing overflows sideways.
3. **Keyboard only:** decide a batch.
   - Tab to the reason, type it, Tab to Approve, press Enter.
   - Focus is in the confirmation. Esc does not close it, and Tab cycles between Go back and Confirm.
   - Enter records the decision, and focus lands on the notice.
4. **Facts first:** on a remark-less journal entry, the party or first account is on the line, whole. The agent's words come under it, violet, cut to two lines until opened.
5. **Roles:** a Human decision and a Delegate decision differ at a glance (colour, border, icon).
6. **The gallery:** a new component has its gallery entry with its states and sample data (see Gallery), and `ui/tests/testGallery.spec.ts` passes.
7. **No raw colours, AA contrast, and real spaces:** `ui/tests/testDesign.spec.ts` passes. Two pieces of inline text (a label and a link) need a real space between them, not just a margin, or a screen reader reads them as one word. Vue's default whitespace mode drops the line break between two elements written on separate lines, so write `{{ ' ' }}`.
8. **The gate:**

   - the token is in `sessionStorage` only;
   - the confirmation repeats the decision, the id, the totals, who decides and the reason;
   - what the page shows is the stored snapshot. That includes an invoice line's description, under its item, whole (wrapped, line breaks kept). An approval recorded before descriptions were in the approved content (Spike 08 r2) has none in its snapshot, so its page shows none, and never takes one from the live draft.
   - r17: a source file is fetched with the token in the header and shown from the bytes it checked (an image from a blob URL; r19: a PDF drawn by pdf.js in a frame sandboxed to an opaque origin, which gets a copy of the bytes, never a URL or the token), never from a URL carrying the token; on an approval, signed files are said to be part of what is approved;
   - r15: a stale approval offers Reject and the reason, never Approve; a statutory form in preview says so in a banner before anything else;
   - v0.3: a line "as entered" on an approval is labelled "not signed" and shown only while the snapshot still describes the live draft (`enteredUnits`); closing or reopening the books is the Human's, with a reason and an explicit confirmation;
   - #11: a self-approval reads "Drafted and approved by … (self-approved)", never as an approval by someone else; approving your own draft confirms against the request's stored content; a policy refusal (403) is explained and keeps you signed in.

9. **The template:** a page that has moved to the design matches its template's Screen (Page templates) at each width and in both themes: its title in `PageHeader`, its states in `StateBlock`, its notices at their level, and its tables with the shared classes. It is off `OWN_H1`.

`node ui/scripts/browser-check.mjs … --theme dark|light --keyboard APB-000n` runs most of this on a synthetic company and reports it.

## Gaps (where RealTimeX's design has nothing for us yet)

- **Role colours.** RealTimeX's design has no colour for who acts. Pacioli's `role-human` and `role-agent` are built from RealTimeX's accent and purple. Ask RealTimeX's designers for role tokens.
- **The host's theme.** RealTimeX does not pass its theme to a Local App. A query parameter on the Local App URL, or a message on change, would let the panel follow RealTimeX rather than the operating system.
- **Input edge and focus.** RealTimeX's Input has no border and no focus ring. In light mode its fill (`#f9f9f9`) barely differs from a card (`#f8fafc`). Pacioli adds a 1 px `border` and RealTimeX's button focus ring to inputs and the textarea.
- **FieldError colour.** RealTimeX's FieldError uses `text-destructive`, which in dark mode is the destructive _surface_ colour, close to invisible as text. Pacioli uses `status-danger-fg`.
- **Link colour.** RealTimeX's link button uses `#36bffa` in light mode too (about 2:1 on white). Pacioli uses a darker accent, `#075f86`, for links and the Human role in light (see Contrast).
- **Tabs.** RealTimeX's Tabs keep production `gray-*` classes. Pacioli takes their resolved values (pill variant) as tokens, and makes the chosen tab bold as well as filled.
- **Toast, Switch.** Not used yet.
