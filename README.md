# Owlgraph Frontend

React + Vite frontend for the Owlgraph ownership mapping platform. Visualises corporate ownership hierarchies as an interactive graph.

**Live (dev):** https://dev.owlgraph.org  
**Backend API:** https://api-dev.owlgraph.org/docs

The `*.onrender.com` URLs still serve the same deployments, but the owlgraph.org domains are canonical — and only those are listed in the backend's `CORS_ORIGINS`, so the frontend must be reached at `dev.owlgraph.org` for API calls to work.

---

## Tech stack

| Layer | Library |
|---|---|
| Framework | React 18 + TypeScript (strict mode) |
| Build and tests | Vite 8, Vitest |
| Graph | Cytoscape.js (the app computes positions itself: `preset` + `concentric`) |
| Map | react-simple-maps + world-atlas (countries) + us-atlas (states) |
| HTTP | Axios |
| Icons | react-icons (Feather set) |
| Hosting | Render (static site) |

---

## Getting started

You need Node 22.

```bash
npm ci
npm run dev        # http://localhost:5173
```

The page now shows the data of the public dev site, for reading only: signing in, or anything
else that would change something, is refused on your computer. For that you run the backend
yourself ([pamten-backend](https://github.com/gemane/pamten-backend#getting-started), with
invented companies to look at), and tell the page to use it:

```bash
cp .env.example .env
npm run dev
```

What CI checks, before you push:

```bash
npm run typecheck
npm run lint
npm test           # one file: npx vitest run src/utils/dates.test.ts
npm run build      # into dist/
```

What a pull request needs: [`CONTRIBUTING.md`](CONTRIBUTING.md). How requests, texts, colours
and names for a screen reader are done here: [`docs/development.md`](docs/development.md).

---

## Project structure

```
src/
├── App.tsx              # the page: tabs, search, which company is open
├── components/          # one file for each panel, picture and dialog
├── hooks/               # what several components share: theme, map data, the back button
├── context/             # who is signed in
├── services/            # every request to the API
├── utils/               # plain functions: names, dates, stakes, the graph's boxes and lines
├── types.ts             # the API's answers as TypeScript types
├── i18n/locales/        # every text, in English, German and Spanish
├── styles/              # one file for each area; tokens.css holds colours, sizes, corners
└── test/                # what the tests share
public/                  # icons and the legal pages
scripts/                 # what the build runs: the version, the legal pages' operator
android/                 # the Android app around the same page (Capacitor)
docs/                    # see below
```

A test stands beside the file it tests: `dates.ts`, `dates.test.ts`.

---

## Documentation

| Topic | Where |
|---|---|
| How a filing becomes a line in the graph, step by step through both repositories | [`docs/overview.md` of the backend](https://github.com/gemane/pamten-backend/blob/develop/docs/overview.md) |
| Features — graph, detail panel, timeline, map, scraper and federation panels, sign-in | [`docs/features.md`](docs/features.md) |
| Releases, versions and the installed app's minimum-version check | [`docs/releases.md`](docs/releases.md) |
| How things are done here: the data in development, requests, screen readers, styles, the graph's help, security updates | [`docs/development.md`](docs/development.md) |
| Play Store data-safety answers | [`docs/store-privacy-answers.md`](docs/store-privacy-answers.md) |
| Reporting a security hole | [`SECURITY.md`](SECURITY.md) |
| The API this app talks to | [pamten-backend](https://github.com/gemane/pamten-backend) |

---

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `VITE_API_URL` | *(required in a production build)* | Backend **origin**, e.g. `https://api-dev.owlgraph.org`. The `/v1` prefix is appended in `services/api.ts`, so don't include it here or requests go to `/v1/v1`. A production build with this unset **throws at startup** rather than falling back — a silent fallback once meant a build could read and write the wrong environment. `npm run dev` without it shows the public dev site's data, for reading only. |
| `VITE_FEEDBACK_EMAIL` | *(unset)* | The address behind **Settings → Send feedback**. Without it the line is not shown. |
| `VITE_DEPLOY_ENV` | *(unset)* | Set to `development` **only on the Render dev static site**. It marks the dev site: an amber strip on every page ("Development site: test data, may be reset or deleted at any time", shorter on a phone, not dismissable), `DEV · ` in front of the tab title, and `<meta name="robots" content="noindex, nofollow">`. Any other value, or none, builds without any of it. Vite writes the value into the code at build time, so in the production release (`release.yml`, which never sets it) the banner's code, text and CSS are dropped from the bundle — nothing of the dev marking ships. See `src/devSite.ts` and `devSiteHtmlPlugin` in `vite.config.ts`. |

---

## Deployment

The app is deployed on Render as a static site built from this repo. Render runs `npm run build` and serves `dist/`. Any push to **`develop`** triggers a redeploy.

The dev static site's environment on Render carries `VITE_DEPLOY_ENV=development` (with `VITE_API_URL`), which shows the development banner. Being a build-time variable, a change to it takes effect with the next build.

---

## Branch model

Two long-lived branches, matching [pamten-backend](https://github.com/gemane/pamten-backend):

| Branch | Deploys to | Purpose |
|---|---|---|
| `develop` | Render (dev) — auto-deploy on push | Integration branch; everything lands here first |
| `main` | nothing yet (production, once it exists) | Only code verified running on the dev deploy |

The flow is **feature branch → PR into `develop` → verify on the dev deploy → fast-forward `main` to `develop`**. `develop` is the default branch, so new PRs target it automatically. Promotion is a fast-forward, never a merge or squash, so the two histories can't drift:

```bash
git checkout main && git pull
git merge --ff-only origin/develop
git push origin main
```

Keep the two repos in step: a change that needs the other repo reaches `main` in the same
promotion round. Branch protection and security updates: [`docs/development.md`](docs/development.md).

---

## Licence

Source code: [MIT Licence](LICENSE)

The database content served by the Owlgraph API is licensed
under [ODbL v1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Built with assistance from Claude by Anthropic and Claude Code CLI.
