# Development

Working on the app: what to run before a push, where the page's data comes from in development, the branch rules GitHub enforces, what the linter checks, how a request and its answer are kept together, what a page is for a screen reader, how security updates arrive, how the dev server may be run and how the styles are made. The start and the branch flow are in the [README](../README.md).

## Before a push

`npm run typecheck`, `npm run lint`, `npm test` and `npm run build`: CI's job `Test & Build`
runs the same four, and nothing is merged before it is green. While you write,
`npx vitest run <file>` runs one test file and `npx vitest <file>` runs it again with every
change. There is no formatter, the code is laid out by hand: if your editor formats when it
saves, switch that off for this repository.

A setup line needs its braces: `beforeEach(() => { mock.mockReset() })`. Without them it gives
the mock back, vitest takes a function it gets back for the cleanup and calls it after the
test, and a mock that rejects fails a test in which nothing is wrong.

A text on the page has its key in all three files of `src/i18n/locales`, and
`i18n.test.ts` fails when one of them lacks it. Whoever does not speak a language says so in the
pull request, and somebody else looks at that text.

## The data in development

The page needs an API, and `npm run dev` gets there in one of two ways:

- **Without a `.env`: the public dev site's data, for reading only.** The page asks the
  dev server it came from, and that passes the question on (`readOnlyApiPlugin` in
  `vite.config.ts`). Whatever is no reading request is answered by the dev server itself
  with a 403 that says why, and never leaves the computer. Everybody who opens the dev site
  sees that database, and the app writes more often than one thinks: opening a company is
  counted, and when somebody is signed in it may start a scrape. No cookie and no token is
  passed on either.
- **With `VITE_API_URL`: a backend of your own,** on this computer, with the invented
  companies of its [sample data](https://github.com/gemane/pamten-backend/blob/develop/docs/sample-data.md).
  Here you can sign in, change things and see the pages for moderators and admins. The start
  page suggests sample companies then, since such a backend holds none of the real groups
  (`src/utils/startExamples.ts`).

The browser cannot ask the dev site's API itself: that API answers the dev site's own page
and no other (`CORS_ORIGINS`). Until December 2026 the page tried, and all a new developer saw
was a start page without numbers and a search without results (backend findings item 447).

The tests use neither, whatever stands in your `.env` (`test.env` in `vite.config.ts`).

## Branch protection

A repository ruleset protects both branches, requiring `Test & Build` on each. `develop` requires a pull request (no approving review, so a solo maintainer can self-merge) and rejects direct pushes. `main` takes no pull request — that's what allows the fast-forward push, since GitHub's merge button can't do one — but a push is accepted only if that exact commit already passed CI on `develop`; anything unverified is rejected. `main` has no bypass actors, and force-pushes are blocked on both; `develop` lets an admin force-merge a red PR when a dev-only experiment warrants it. CI runs on pushes and PRs to both branches.

Keep the two repos in step — a frontend change that needs a backend change should reach `main` in the same promotion round, since both deploy from the same branch names.

## Linting

`npm run lint` runs ESLint over the TypeScript, the tests and the scripts
(`eslint.config.js`): the recommended sets of ESLint and typescript-eslint, and React's
rules of hooks. The job `Test & Build` runs it after the type check, and everything it
reports fails the job (since 2026-12-27).

- **A hook names everything it uses.** Six callbacks in `App.tsx` left out `t`: after a
  switch of the language their messages still came in the old one. Where a dependency is
  left out on purpose, the line says so
  (`// eslint-disable-line react-hooks/exhaustive-deps -- <the reason>`). The two dashes
  matter: without them the reason is read as part of the rule's name and nothing is
  switched off. A comment that switches off nothing is reported as well.
- **Two rules are off**, `set-state-in-effect` and `refs`: they ask for what the React
  Compiler needs, and the app does not use it.

The linter is a development tool: none of its packages is in what ships. They are under
MIT, Apache 2.0, ISC and BSD licences, but for `caniuse-lite`, a table of browser versions
under CC-BY-4.0 that the hooks plugin brings along.

ESLint does not see an answer that comes too late; that is the next section.

## Requests and their answers

Two requests do not end in the order they began, and a page that takes the last answer for
the right one shows one company's data under another. The rules, from backend findings
item 414 (2026-12-27):

- **An answer is shown only under the question it answers.** The reader selects a company,
  then the next one, and the first answer arrives last: the companies at the address before
  stood in the next one's list, the numbers by headquarters under "Registered", the open
  reports under "Reviewing", and the result list opened under an emptied search field.
  Three ways keep it out, from the simplest:
  1. a React `key` that names the question (`<SameAddressList key={…}>`,
     `<PersonView key={node.id}>`): the next question gets a component of its own, and the
     old one's answer and state go with it;
  2. a flag in the effect that its cleanup takes back
     (`let live = true … return () => { live = false }`);
  3. the answers kept by question, and what is on screen looked up there
     (`hooks/useMapData.ts`; for a panel about one company or person, `hooks/useAnswer.ts`).
- **An answer may also come too early.** The companies of a country opened by its link came
  before the numbers and were dropped, and the panel then loaded for ever. Nothing may
  depend on which of two requests ends first (`src/MapData.render.test.tsx`).
- **An answer may not come at all.** The country's panel then said "loading" for ever, the
  map that there were no companies yet, the search "No match" or nothing, a company's panel
  stayed blank, the moderators' queue said "Nothing here." and the settings that two-factor
  was off (items 421 and 448). What the reader asked for and could not be fetched is said
  where it would stand, with a way to ask once more: `<NotLoaded onRetry={…} />`
  (`components/Notes.tsx`). Nothing says "there is none" or "it is off" before an answer
  said so, and a failed request sets no such state: not `[]`, not `false`. What a page shows
  without being asked (its numbers, the list of countries) is asked for again in the
  background (`utils/untilAnswered.ts`).
- **A choice goes back when its answer does not come.** The switch said "Voting power" over
  a graph that showed ownership, and pressing it once more did nothing. The day, the levels
  and the reading go back to those of the graph on show (`backToShown` in `App.tsx`).

A test for this holds the answers back and gives them in the wrong order (`held` in that
file).

## Headings and landmarks

A screen reader does not show the layout. Who uses one jumps from area to area and from
heading to heading, so both have to be there and say what the eye sees. Until 2026-12-27
the app had no main area and no top-level heading, and under a company's name (level 2)
its sections began at level 4 (backend findings item 433).

- **Areas.** The header holds the tabs (`<nav>`), the search stands apart
  (`role="search"`), the graph or the map is a named `<section>`, and the panel is
  `<main>`: the picture cannot be read out, and what it shows stands in the panel in
  words. Every tab has exactly one `<main>` (`App.tsx`). Nothing stands outside an area,
  the dev site's strip included (`<aside>`). The legal pages are built the same way:
  header, `<main>`, footer.
- **One `h1` a view, and it says what the view is about:** the company, the person or the
  country, else the name of the page. A view that shows no title has one for a screen
  reader only (`components/ViewTitle.tsx`): the start, the settings, the list of
  countries, the timelines, and the company panel while it loads.
- **No level is skipped.** The sections of a view are `h2`, a section inside another one
  is `h3`. In the company and person panel `Section` and `CollapsibleSection` take their
  level from where they stand. A section that folds has its button inside the heading
  (`<h2><button aria-expanded>`), so it is found as both. A dialog's title is an `h2`.
- **A title looks as its class says, never as its level.** `base.css` takes the browser's
  own look from `h1` to `h6`, and a test fails on a rule that names one of them. So a
  level can follow the structure without moving a pixel.

## Names, states and dialogs

A screen reader says what a control is called and what state it is in. Both are easily
left out, because the eye takes them from an icon, a colour or a place. And whoever works
without a mouse has to get everywhere with the keyboard. The rules, from backend findings
item 434 (2026-12-27):

- **Everything to press or to fill in has a name:** `aria-label` on a button that shows
  only an icon and on a list to choose from, `<label htmlFor>` where the words stand above
  a field. A placeholder is no name, it goes with the first letter typed; axe takes it for
  one, so a test reads the code for a field that has nothing else.
- **A message is read out as it appears.** What went wrong is an `ErrorNote`
  (`components/Notes.tsx`, `role="alert"`): without the role, who does not see it presses the
  button again and hears nothing. What was done, in place of the form that did it, is a
  `DoneNote`: it takes the focus, which was in the form and went with it.
- **The chosen one of several says so,** not only by its `--active` class: the open tab
  with `aria-current="page"`, a button of a group with `aria-pressed`.
- **A role is a promise about the keys.** Who hears "menu" or "radio button" uses the arrow
  keys. `ActionMenu` keeps the promise: the focus goes to its first item, ↓ and ↑ walk the
  items round, Home and End go to the ends, Tab closes it and goes on. The filters' choices
  were radio buttons without the keys; a choice closes that panel, so the first arrow would
  have closed it, and they are plain buttons with `aria-pressed` now (backend findings
  item 435).
- **A number after a title has a space before it** (`Count` in `NodePanel.tsx`), or
  "Subsidiaries 15" is heard as "Subsidiaries15".
- **The Tab key gets to every box that scrolls.** Chrome and Firefox stop at one without
  controls by themselves, Safari does not. A box that may hold nothing but text is a stop
  itself (`tabIndex={0}`, and `role="group"` on a plain `<div>`): the list of past
  scrapes, a timeline, the queue of reports, a wide table on the legal pages. Its name
  comes from the title or the tab that stands over it (`aria-labelledby`), not from an
  `aria-label`: with that, Android's screen reader reads the label alone and leaves out
  the rows. The box of a whole page needs nothing as long as something in it is a stop,
  for the arrow keys move the page on from there.
- **The page says which language it is in.** `i18n/index.ts` sets `<html lang>` with every
  switch, or German words are read with English sounds.

**A dialog is made with `components/Modal.tsx`,** whatever is in it. It says that it is
one and what it is called (`label`, the title it shows), its X has a name, and it takes
the focus: the field with `autoFocus`, else the dialog itself. When it closes, the focus
is back where it came from. A press beside it closes it, if it began there: whoever marked
the words of a note with the mouse and let go beside the dialog lost the note.

- **Only the topmost layer can be used.** `hooks/useLayer.ts` sets `inert` on `#root` and
  on every layer beneath the topmost, so neither the mouse nor the Tab key nor a screen
  reader gets there. The picture opened big and "Update required" are such layers too, the
  second one without a way out.
- **What can be opened is left in one way.** `utils/wayOut.ts` knows what is open, and
  Escape leaves the one opened last and no other. So does Android's back gesture
  (`hooks/useAndroidBackButton.ts`), which used to turn the page beneath an open dialog. A
  dialog is known there through `useLayer`; a menu, the filters and the graph's key through
  `hooks/usePopup.ts`, which also closes them on a press beside them and gives the focus
  back; the search's list calls `enter` itself. Something new that opens uses one of the
  three, and no `keydown` listener of its own.
- **A press beside something is heard with `usePressBeside`** (in `hooks/usePopup.ts`), for the
  mouse and for a finger: the graph keeps a touch for itself, and no `mousedown` follows. The
  search's list, which knew the mouse only, stayed open over the graph on a phone.
- **What must stay usable over a dialog stands beside `#root`** (a portal into the body):
  `Toast` and `UpdateGate`. What a refresh has brought is said when it ends, and a dialog may
  be open by then. This is also why it is not the browser's own `<dialog>`: that one lies over
  everything, whatever its `z-index`, and switches everything else off.
- **Open a dialog beside the row it is about, not in it.** React hands what happens in a
  dialog on to the components it was opened from. `Modal` keeps the click to itself, but a
  row also takes the right click and the long press for its menu, and the field for a note
  needs them to paste.

## What the tests see of it

`src/a11y.test.tsx` opens the views and dialogs of the real app, for a visitor and an
admin, at a desktop's and a phone's width, and the legal pages, and lets axe-core look for
what is wrong. (axe-core is a development tool under MPL 2.0, without packages of its
own.) What to know about it:

- **jsdom draws nothing, and axe needs some answers from a browser.** Without
  `document.elementFromPoint` its two rules for the main area and the top-level heading
  stop half way. axe does not count that as a violation, so the test was green over a
  page that had neither. `src/test/axe.ts` supplies what axe asks for, and fails when a
  rule could not finish.
- **What axe does not ask is asked beside it** (`unsaid` in `src/test/axe.ts`): the chosen
  one of several that says so by its class only, a `<label>` that belongs to no field, a
  box that scrolls (told from the stylesheets) without a stop for the Tab key, and one
  whose label would hide its rows on Android. Contrast is computed in
  `styles/tokens.test.ts`.
- **What only a browser can show:** jsdom does not know `inert`, so the tests look at the
  attribute. That the Tab key stays inside a dialog was seen in Chromium, and has to be
  looked at again when `useLayer` changes.
- **What it reports and is no gap stands in the test by name,** with the reason: the panel
  of a map that is still loading scrolls by its class and holds a single line.
- **`getByText` means what is seen.** It does not find a title for a screen reader only
  (`src/test/setup.ts`); `getByRole('heading')` does. Before, waiting for a company's name
  ended while the panel was still loading, and "there is no such button" was asked of an
  empty panel.

## A new mark needs an entry in the help

The Data tab explains every mark that does not say in words what it means
(`components/GraphHelp.tsx`): a colour, a shape, a line or a symbol, and a word whose
explanation is a hint on hover, because a phone has no hover. The list was kept by hand, and
in December 2026 it explained eleven marks while the app drew three times as many (backend
findings item 437). Since then `GraphHelp.test.tsx` reads the code and fails on a mark
without an entry:

- **every element with a `title` that is no control**, in every component: all its classes
  must be shown in the help;
- **every rule of the graph's stylesheet** (`buildStylesheet`): a new line style or box style
  must have its sample (`src/test/graphStyles.ts` says which).

What needs no entry stands in a list with the reason ("the address in full, where the line
is cut off"). The test does not see a mark that has neither, such as a new
colour of a pin on the map: write its entry unasked.

- **The sample is the app's own**, its component (`OwnershipBadge`) or its class, never a
  copy: it cannot look different from what it explains. The boxes and lines are the samples
  of the graph's legend (`.graph-legend__…` in `graph.css`).
- **The text says what it means for the reader**, above all whether the number is in the
  total, in one or two sentences. The name of a button or a label is passed in
  (`{{allLevels}}`), or it is another one after the next change of words.
- **A sample too long for its column** goes above its text (`wide`). German is the longest:
  "12 Tochtergesellschaften".

A new source needs its sentence in the three languages too, `coverage.what.<name>`; until
then its card shows the server's English one.

### A new box or line in the graph

- **A kind of box joins two lists** in `utils/entityColors.ts`: `ENTITY_COLORS` and
  `ENTITY_SUBTYPES`. The rules that colour it, the ⓘ legend, the exported picture and the
  help are made from them.
- **A rule for a line stands after the rule for every line** (`selector: 'edge'`). In
  Cytoscape the last rule that fits wins, not the more exact one.
- **It gets a row in the ⓘ legend,** or `GraphLegend.test.tsx` names the reason why the help
  is enough.

`Graph.test.ts` ("the legend shows what the graph draws") compares the style a box or a line
ends up with to its sample, because reading the rules is not enough. A 13D group was meant to
be amber, and every text and sample said so; until December 2026 its diamond was drawn in a
company's blue, since it had joined the first list only, and its members' lines in the grey of
any line and with an arrow, since their rule stood too early (backend findings item 438).

## Security updates

**Security updates** (since 2026-10-24). The CI job `Dependency audit` runs `npm audit` on every push and PR: production dependencies at high or critical fail the job (that is what ships — the web bundle and the Android app), the dev tree (vite, vitest, the Capacitor CLI) only warns, since those advisories are frequent and reach no user. It is not a required check, so an advisory without a fixed release does not block unrelated work. Dependabot opens a PR against `develop` for a locked package with a known vulnerability (`.github/dependabot.yml`: security updates only, no version-bump PRs). To clear a finding by hand run `npm audit fix` — with a current npm (`npx -y npm@latest audit fix`) if the installed one crashes in its peer resolver, and never with `--legacy-peer-deps`, which drops peer packages such as `@testing-library/dom` from the lock. When the only fix `npm audit` offers is a breaking change to the package that pulls the vulnerable one in, pin the patched version under that package in `overrides` instead — e.g. `"xcode": { "uuid": "^11.1.1" }` (2026-10-27, GHSA-w5hq-g745-h8pq: the Capacitor CLI's `xcode@3` locks `uuid@7`, and the offered fix was a CLI downgrade; `xcode` only calls `uuid.v4()`, which 11 still exports for `require`). Also `"tar": "^8.2.3"` (as `^8.1.0` on 2026-12-03, Dependabot alerts 8–10 and 14–27, fifteen of them high: path escapes through symlinks, PAX header forgery, extraction deadlocks; every fix is in tar 8.0.x. Raised on 2026-12-30 by a PR of Dependabot's, which changes an override too: eight advisories, two of them high, reach 8.1.0 and none 8.2.3). The Capacitor CLI asks for `tar@^7.5.3`, and its newest release (9.0.0) still does, so only an override reaches 8. The CLI makes one call, `tar.extract({ file, cwd })`, on its own bundled template archives (`util/template.js`, `util/spm.js`); all five of them unpack to the same files with the same modes under 7.5.22, 8.1.0 and 8.2.3, and `npx cap sync android` runs through. tar 8 needs Node 22, which every workflow uses. Check this override again when the CLI moves to tar 8 itself.

**The dev server never listens on a public address** (2026-12-08). `npm run dev` stays on `localhost`; to look at a build from another machine, serve the static output of `npm run build` or forward the port through SSH (`ssh -L 5173:127.0.0.1:5173 <host>`). Never `--host 0.0.0.0`, never `server.allowedHosts: true`. A dev server executes code on the machine it runs on, so a flaw in it is a flaw in that machine: vite 8.3.5, started with `--host 0.0.0.0` for a preview, was taken over 36 seconds after it came up through GHSA-p4f5-76q4-ffq7 (critical: remote code execution through the `__vite-browser-external` virtual module, vite 8.3.0–8.3.6, fixed in 8.3.7), and everything the account could read had to be replaced. `package.json` asks for `vite ^8.3.8` since then, so no install can resolve the affected range.

**`npm audit` does not see every advisory.** That one was published in vite's own repository on 2026-11-10 and four weeks later was still in neither the GitHub advisory database nor npm's, so the audit job and Dependabot both reported nothing. For the tools that run code on a developer machine (vite, vitest), read the project's own list when updating: `gh api repos/vitejs/vite/security-advisories`.

## Styling

All styles are plain CSS; there is no CSS framework and no CSS-in-JS. Class names are
global, so a class has one meaning in the whole app.

### The files

`src/index.css` is only a list: one `@import` per file of `src/styles/`. Vite bundles
them into one stylesheet in that order.

| File | Holds |
|---|---|
| `tokens.css` | the design tokens (below) |
| `base.css` | reset, app shell, loading bar, the notice for what could not be loaded, toast, update gate, theme and language switches |
| `layout.css` | the two panels, tabs, bottom navigation, breadcrumb, welcome overlay |
| `search.css` | the search field and its results |
| `panel.css` | the node panel: details, sections, industry tree, sources, action menus |
| `timeline.css` | the timeline |
| `graph.css` | the graph canvas and its controls: top bar, legend, filters, tooltips |
| `map.css` | the map and its panel |
| `account.css` | login, settings, two-factor, user management |
| `moderation.css` | reports, the flag queue, the duplicate review |
| `scraper.css` | the Scraper tab: sources, runs, imports, federation, coverage |
| `mobile.css` | the phone layout: what changes below 640 px, across all areas |

**The order matters.** Two rules of the same specificity are decided by which comes
later, so a file further down the list wins. `tokens.css` is first and `mobile.css` is
last, because the phone layout overrides the areas above it. A new rule goes into the
file of its area; a new file goes into the list in `index.css`
(`src/styles/tokens.test.ts` fails when a file is missing from it).

A `[data-theme="light"]` rule sits in the file of the class it restyles: beside its
base rule, or under the heading "Light theme" further down in that file.

The tests that assert on the stylesheet's text (`layout.test.ts`, `tokens.test.ts`) read
all the files in list order through `src/styles/readStyles.ts`.

### Design tokens

The colours used three times or more are custom properties in `src/styles/tokens.css`:

- `:root` holds the dark theme, which is the default. Which theme a visitor gets is decided
  twice, by the same rule: by the script in `index.html` before the first paint, and by
  `useTheme` once the app runs. The build lets that script through the page's security
  policy by the hash of its text (`vite.config.ts`).
- `[data-theme="light"]`, right below it, overrides the names whose light value differs.
  A name without a light value is the same colour in both themes (`--accent`, `--danger`).
- A rule uses `var(--text-muted)` and needs no light-theme rule of its own.

A colour close to a token takes the token: a text grey a few steps from `--text-muted`
is `--text-muted`, a link is `--text-link`, a hovered row is `--surface-hover`. The
near shades that once stood beside the tokens (about sixty, each with its own light
rule) were merged into them in December 2026.

A family of its own has tokens of its own: `--letterbox` and `--letterbox-line` (the
letterbox addresses on the map), `--scrim` (the dimmed backdrop of an overlay) and
`--glass` (the graph's floating panels). Their tints are written with `color-mix` from
the token, at the opacity the rule needs.

About thirty colours are still written as a literal: each is used once (
the amber of an approximate location, the orange of the "narrative" reading grade, the
two-factor danger button). A token for one use would only move the value.

A translucent tint is written from its base token, not as a new colour:

```css
background: color-mix(in srgb, var(--accent) 15%, transparent);   /* the accent at 15 % */
```

That is the same pixel as `rgba(74,144,217,0.15)`, and it follows the token. A tint used
three times or more has a token of its own (`--danger-10`, `--shadow-45`).
A status has one set of colours, whatever shows it (a badge, a row's marker, a button):

| Status | Text | Fill | Line |
|---|---|---|---|
| success | `--text-success` | `--surface-success` | `--border-success` |
| warning | `--text-warning` | `--surface-warning` | `--border-warning` |
| danger | `--text-danger` | `--surface-danger` | `--border-danger` |
| info | `--text-link` | `--surface-info` | `--border-info` |

A new badge takes these, not a green of its own.

`src/styles/tokens.test.ts` fails on a `var()` that names no token, a token nothing
uses, and a light override equal to its dark value.

### Colours on the graph's canvas

A canvas does not see the stylesheet: Cytoscape and the PNG export take a colour as a
string. They read it from the same file through `src/styles/tokens.ts`:

```ts
import { token } from '../styles/tokens'
token('edge', theme)      // the value of --edge in that theme
token('edge-votes')       // no light value: the same in both
```

- `tokens.ts` parses the text of `tokens.css` (bundled with `?raw`), so there is one
  definition and no copy to keep in step. The theme is an argument, because the export
  draws for the theme it is told.
- The graph's own colours are the `--entity-*` (a node type's fill and its `-line`),
  `--edge*` and `--node-selected` tokens. `src/utils/entityColors.ts` builds the node
  palette from them; the legend, the panel's row markers and the export read that.
- A colour for the graph goes into `tokens.css`, never into `Graph.tsx`,
  `GraphLegend.tsx`, `exportPng.ts` or `entityColors.ts`: the test fails on a literal
  there, on a `token()` that names no token, and on a token nothing reads.
- In tests every stylesheet is empty except `tokens.css` (`test.css.include` in
  `vite.config.ts`).

The timeline's event kinds are coloured from tokens too, in the DOM: `TimelinePanel.tsx`
gives the dot and the label `var(--role)`, `var(--timeline-in)` and so on as an
inline style. A kind's colour must be a themed token: the label is small text on the
panel, and one fixed colour is too dark on the dark panel or too pale on the light one.
The tests fail on a colour literal in the two timeline components and on a `var()` in
any component that names no token.

**What a relationship is has one colour everywhere.** The kind of a holding
(`--ownership-majority`, `--ownership-minority`, `--ownership-controlling`) and a role
(`--role`) are one themed pair each. The graph's line, its legend, the exported picture,
the badge in the overview and the row of the timeline all read that pair — never a
colour of their own, and never a second token with a similar value. The light value is
dark enough to be read as text on the white panel, so the graph's lines are darker in
the light theme too.

In the DOM a component names the token, it does not copy its value: a node type's
marker is `var(--entity-company)` (`fillVar` / `borderVar` of the palette in
`utils/entityColors.ts`), the credibility score a status token. Only the canvas, the
exported picture and the map take the value. `index.html` and `public/manifest.json`
are the one exception: the browser bar is painted before a stylesheet loads, so they
spell the page colour out, and a test keeps them equal to `--page`.

The legal pages (`public/legal/`) are standalone: they must render without the app, so
`legal.css` cannot read `tokens.css`. It repeats the values of six tokens (page, text,
muted text, border, link, surface), light by default and dark under the system's
colour scheme, and a test keeps them equal. Change a token, and the test names the
line of `legal.css` to change with it. On a phone a table of three columns has the first
one above the other two; it is known by its third heading.

The map reads the `--map-*` tokens the same way (`MapView.tsx`, `MapDetail.tsx`,
`utils/mapBasis.ts`): the pins and the countries under them by basis (amber for
headquarters, violet for registered), the world's own colours per theme, and the blue
scale by number of companies, which is computed between `--map-count-low` and the accent.

### Sizes

Type has tokens (`src/styles/tokens.css`), like the colours:

| | Tokens |
|---|---|
| Size | `--font-size-2xs` 10 px, `-xs` 11, `-sm` 12, `-md` 13, `-lg` 14, `-xl` 16, `-2xl` 18 |
| Weight | `--font-weight-regular` 400, `-medium` 500, `-semibold` 600, `-bold` 700 |
| Family | `--font-mono` for ids and codes; everything else inherits the body's system font |
| Line height | `--line-tight` 1.15 (a heading), `--line-snug` 1.3 (a name that may wrap), `--line-normal` 1.4 (a short text), `--line-relaxed` 1.5 (a paragraph) |
| Letter spacing | `--tracking-slight` 0.01em, `--tracking-label` 0.06em (an uppercase label), `--tracking-wide` 0.08em (a section title, a code read off by character) |

- **Font sizes:** a rule writes `font-size: var(--font-size-md)`. Only a heading larger
  than the scale (the start page, a dialog's title) states its own size, in whole pixels.
  A test fails on a size or weight the scale holds that is written as a number.
- **Line height and letter spacing:** always a token. Twelve line heights and eleven
  spacings, in `em` and `px`, stood for these seven intentions until December 2026;
  `line-height: 1` (an icon) and `letter-spacing: 0` (switching a label's off) stay.

### Corners

A corner is one of `--radius-xs` (2 px: a bar), `--radius-sm` (4 px: a tag),
`--radius-md` (8 px: a button, an input, a row), `--radius-lg` (12 px: a card, a dialog),
`--radius-pill` (a chip) or `--radius-round` (a dot). A test fails on a number.

### Inline styles

A component styles through a class. `style={{ … }}` is for what only the data knows: the
colour of a kind, a position, a depth, a width in per cent. A fixed value there (a
margin, a cursor) is a rule the stylesheet's tests never see, and a test fails on one.

### Touch

A control is drawn as small as the design wants and answers under a finger on at least
44 px (`--touch-target`): `base.css` gives the controls it lists an invisible `::after`
of that size, under `@media (pointer: coarse)` only, so nothing moves and a mouse is not
affected. **A new small button or icon goes into that list** (both selectors; a test
checks they match and that every class exists). Not in it, on purpose: full-width rows
of a list (they lie edge to edge, 31 px high), links inside a sentence, and `<select>` /
`<input>`, which take no pseudo-element — give those their height directly.

### Motion and dimming

A transition takes `--duration-fast` (a hover, a press) or `--duration-slow` (something
that slides or glows). `base.css` switches every transition and the entrance animations
off for who asked the system for reduced motion; a spinner keeps turning. A disabled
control is dimmed with `--opacity-disabled`, an out-of-date row is dimmed by colour: a fainter fill, its words and badges in `--text-muted`, and only its marker and icons at `--opacity-dimmed` — opacity on the whole row took its badges under the contrast standard. The graph dims the same things the same way (`DIM_NODE`, `DIM_EDGE` in `Graph.tsx`): a node's fill and border fade and its name turns `--text-muted`, a line fades through `line-opacity` — never `opacity` on the whole node, which made white names on a pale box unreadable.

### Layers and shadows

What lies over what is one ladder of `--z-*` tokens in `tokens.css`, lowest first, each
with the things on it. A rule writes `z-index: var(--z-modal)`, never a number; a new
layer is added to the ladder in order (a test checks both). A control of the list under
*Touch* is positioned on a touch screen, so it is drawn over everything before it that has
no layer: a box that something hangs out of, as the open Filters do out of a phone's
canvas, needs a layer itself (`.mobile-canvas`). A mouse shows nothing of this. A floating thing casts one
of four shadows by how far it floats: `--shadow-sm` (a chip), `-md` (a menu, a tooltip),
`-lg` (a card, a dropdown), `-xl` (a dialog). The light theme casts them softer. What can
be used while a dialog is open is another matter: *Names, states and dialogs*, above.

### The exported picture

`utils/exportPng.ts` draws the frame round the graph on a canvas, so it cannot use the
stylesheet; it reads the same tokens through `token()`: its colours, its weights
(`--font-weight-*`) and its small sizes (`--font-size-*`). Only the brand name and the
company's title state their own size. The legend draws a thing as the graph draws it: a
rounded square for a company, a circle for a person, a diamond with a dashed border for a
13D group, a dashed or dotted line where the graph's is. A colour the graph writes as text (a voting-power percentage) needs a value
for each theme.

### A line's label in the graph

An owner's line carries its percentage near the owner, 60 px along the line
(`EDGE_LABEL_OFFSET`), but never past the middle: `placeEdgeLabels` in `Graph.tsx` sets
the distance for each free line from where its two nodes stand, after a layout and while
a node is dragged. A fixed distance put the label under the company's box whenever a
holder stood close to it. The tree's lines place their own labels (`applyTreeRoutes`).

### Keyboard focus

`base.css` draws one ring (`--focus-ring`) round whatever the Tab key reaches, with
`:focus-visible`, so a click draws none. Do not write `outline: none` on a new control.
A text field is the exception: it removes the outline and shows `--focus-halo` on its
border; a test fails when a rule removes the outline and no halo stands for it. A dialog
has the focus when it opens, but is no stop of the Tab key, and has no ring. A row that
fills a scrolling list takes the ring inside (`outline-offset: -2px`, the list in
`base.css`), where the list cannot clip it, and so does a box that fills its panel.

The other sizes have no tokens, but one scale; use a value from it:

- **Spacing** (padding, margin, gap): 2, 4, 6, 8, 10, 12, 14, 16 px, then 20, 24, 28, 32;
  1 and 3 px only inside a badge. No 5, 7, 9, 11 or 13 — a test fails on them.
- **Corner radius:** 2, 4, 6, 8, 10, 12, 14 px; `99px` for a pill, `50%` for a circle.
- **Phone layout:** `@media (max-width: 640px)`; `480px` only for the very narrow case.

### The two themes

A theme is a set of token values. A rule is written once and names tokens; it never
begins with `[data-theme="light"]` (a test fails on that, bar `color-scheme`). When a
thing must differ between the themes, give the token a light value in `tokens.css`, or
add a token. Two that exist for this: `--tint` (white on dark, black on light) for a
faint fill or hairline, `color-mix(in srgb, var(--tint) 8%, transparent)`; and `--glass`
for a floating panel over the canvas.

### Contrast

Text meets WCAG AA: 4.5 : 1 against what it stands on. A test holds every token that
colours text (`--text-*`, `--grey`, `--steel`, `--ash`) to it on the page and both panel
surfaces, in both themes. Three rules follow from that:

- **Text in the accent colour** takes `--text-accent`, not `--accent` (which is for lines,
  tints and fills); text in green takes `--text-success`, not `--success`.
- **A text colour reads on every surface token** (`--surface-*`), not only on the plain
  panel: a green word on the green tint is the usual case.
- **A button with white words** is filled with `--accent-solid`, or `--danger-solid`
  when it deletes. A test finds any rule with white words on another fill.
- **A new muted grey** cannot be fainter than `--text-faint`: there is no room below it.

- **A node type's badge** names its colour once (`--badge: var(--entity-person)`); the
  rule mixes a fifth of it into the fill and half of it into the text colour for the
  words. A node colour is a fill for white words, never text on its own tint.
- **The badge of a holding or of a role** mixes a quarter of the text's colour into the
  relationship's own. The pure colour reads on the white panel, but not on the fill of a
  row ("Majority" had 4.20 : 1 there in the light theme, and 3.45 : 1 on the picked row).

Not held to it: a disabled control and the logo.

### The dev banner

`src/styles/dev-banner.css` styles the amber strip of the dev site. It is the one
stylesheet `index.css` does not list: `components/DevBanner.tsx` imports it, so it is
loaded only where the banner is and production carries none of it. Its two colours are
defined in the file for the same reason; its type and its layer are the shared tokens.

### Adding a colour

1. Use an existing token when one fits — also when it is only close: a shade of its
   own next to a token is what this list is here to prevent.
2. Otherwise add the name to `:root`, and to the light block when the light theme needs
   another value.
3. Do not add a `[data-theme="light"]` rule for a colour a token can carry.
