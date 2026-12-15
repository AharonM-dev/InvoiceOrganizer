# Visual regression tests

Screenshot tests of every routed page and its states (empty, error, dialogs, overlays) across
viewports and colour schemes. A refactor that is meant to change nothing on screen must pass
them with zero diffs.

## Commands (from `client/`)

| Command                                   | What it does                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| `npm run test:visual:docker`              | Compare against the baselines, inside the Playwright Docker image        |
| `npm run test:visual:update`              | Re-render the baselines (commit them with the change that explains them) |
| `npm run test:visual:docker -- -g review` | Any `playwright test` argument, e.g. one scenario                        |
| `npm run test:visual:capture`             | Re-capture the API fixtures from a running dev API (rarely needed)       |

Docker must be running. CI runs the same command (`.github/workflows/ci.yml`, job `visual`).

## How a run works (and stays quick)

- **Dependencies**: Linux `node_modules` live in a Docker volume named after the lockfile and the
  image (`invoice-organizer-visual-deps-<hash>`), shared by every checkout and worktree. Only the
  first run with a new lockfile fills it (`npm ci`, about 2 minutes); later runs skip it. Old
  volumes are not removed automatically: `docker volume ls -q -f name=invoice-organizer-visual-`.
- **App**: inside the container the app is built once (`ng build --configuration development`,
  the same bundles `ng serve` would give) and served as static files by `serve-static.mjs`.
- **Workers**: the shots run in parallel (`fullyParallel` on the `visual` project), on Playwright's
  default number of workers (half the CPUs Docker has). When Docker is busy with other runs, fewer
  workers can be quicker: `npm run test:visual:docker -- --workers=2`.

Running `npm run test:visual` directly on Windows or macOS will not match: the baselines are
rendered by Linux Chromium in `mcr.microsoft.com/playwright:v<@playwright/test version>-noble`.

## How the pages are made deterministic

- **API**: every `/api/**` request is answered from `fixtures/api.json`, captured once from the
  dev API (DevSeeder demo user, Fake extraction). A request without a fixture fails the test.
  States such as empty or error are per-scenario overrides in `support/scenarios.ts`.
  `GET /api/invoices/{invoiceWithFile}` (the edit page) was added to `api.json` by hand, from the
  captured list entry and the draft that invoice was saved from; the next capture records it.
  `GET /api/documents/waiting` (the shell's waiting count) was added the same way, from drafts 3
  and 2 as two items to review.
- **SignalR**: `/hubs/ocr` is faked (handshake and `JoinUserGroup`); a scenario sends
  `OcrFinished` itself with `sendOcrFinished`.
- **Clock**: starts at noon on `fixtures/meta.json` `capturedAt`, Israel time, so "this month"
  on the dashboard is always the month the fixtures were captured in.
- **Fonts**: the Google Fonts stylesheet (Rubik 400–700) is answered with the same weights from
  `@fontsource/rubik`, so nothing is fetched from the network.
- **Motion**: `prefers-reduced-motion: reduce`, CSS animations disabled at capture time, and the
  tests wait for fonts, images and Chart.js canvases to settle.
- **Auth**: a user is put in `localStorage` before the app starts; no login.

## Matrix

`support/scenarios.ts`: every scenario × 3 viewports (desktop 1440, tablet 768×1024, mobile
390), minus the states that exist at some widths only: 117 baselines. The app is light only
(G3-05), so there is no theme axis.

Page shots grow the viewport to the full height of the app's scroll container; overlay shots
(dialogs, pickers, drawer, menus, sheets, toast) are taken at the viewport size.

## Comparison

`playwright.config.ts`, `toHaveScreenshot`: `maxDiffPixels: 0` and `threshold: 0.01`. No pixel may
differ, and a pixel differs once its colour moves by more than about 2.6 of 255 (in grey).
pixelmatch also skips pixels it detects as anti-aliasing (Playwright doesn't expose that option), so
a 1px line between a darker and a lighter edge can change without failing.

- **Why not Playwright's default (0.2):** it let a faint 1px input shadow (3 to 9 of 255) pass
  for weeks in the supplier and settings baselines.
- **Why not 0:** dialogs and overlays repaint 1 to 2 of 255 differently from run to run, even in
  the same Docker image, so 0 fails at random.

A diff at this setting is a real change: look at it, then re-baseline with
`npm run test:visual:update`.
