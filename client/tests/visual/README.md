# Visual regression tests

Screenshot tests of every routed page and its states (empty, error, dialogs, overlays) across
viewports and colour schemes. A refactor that is meant to change nothing on screen must pass
them with zero diffs.

## Commands (from `client/`)

| Command                                    | What it does                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| `npm run test:visual:docker`               | Compare against the baselines, inside the Playwright Docker image        |
| `npm run test:visual:update`               | Re-render the baselines (commit them with the change that explains them) |
| `npm run test:visual:docker -- -g reports` | Any `playwright test` argument, e.g. one scenario                        |
| `npm run test:visual:capture`              | Re-capture the API fixtures from a running dev API (rarely needed)       |

Docker must be running. The first run fills a Docker volume with Linux `node_modules`, so it takes
a few minutes longer. CI runs the same command (`.github/workflows/ci.yml`, job `visual`).

Running `npm run test:visual` directly on Windows or macOS will not match: the baselines are
rendered by Linux Chromium in `mcr.microsoft.com/playwright:v<@playwright/test version>-noble`.

## How the pages are made deterministic

- **API**: every `/api/**` request is answered from `fixtures/api.json`, captured once from the
  dev API (DevSeeder demo user, Fake extraction). A request without a fixture fails the test.
  States such as empty or error are per-scenario overrides in `support/scenarios.ts`.
- **SignalR**: `/hubs/ocr` is faked (handshake and `JoinUserGroup` only).
- **Clock**: starts at noon on `fixtures/meta.json` `capturedAt`, Israel time, so "this month"
  on the dashboard is always the month the fixtures were captured in.
- **Fonts**: the Google Fonts stylesheet is answered with the same families from `@fontsource`,
  so nothing is fetched from the network.
- **Motion**: `prefers-reduced-motion: reduce`, CSS animations disabled at capture time, and the
  tests wait for fonts, images and Chart.js canvases to settle.
- **Auth**: a user and the app theme are put in `localStorage` before the app starts; no login.

## Matrix

`support/scenarios.ts`: scenarios × `COMBOS`. All four app theme × OS colour scheme pairs at
1440px; only matching pairs (dark/dark, light/light) at 1024px and 390px. Page shots grow the
viewport to the full height of the app's scroll container; overlay shots (dialogs, pickers,
drawer, mobile menu) are taken at the viewport size.
