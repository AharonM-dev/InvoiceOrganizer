import { defineConfig, devices } from '@playwright/test';

/*
 * Projects:
 * - e2e:     functional tests against the real API running in Development (seed user, Fake
 *            extraction provider). `npm run e2e`.
 * - visual:  screenshot tests with a mocked API (tests/visual). The baselines are rendered in the
 *            official Playwright Linux image, so run them in Docker: `npm run test:visual:docker`.
 * - a11y:    axe-core report per page, with the visual suite's mocked API
 *            (tests/a11y). Report only: `npm run test:a11y` rewrites tests/a11y/axe-baseline.*.
 * - capture: records the visual fixtures from a running dev API. Defined only under
 *            `npm run test:visual:capture`, so it never runs by accident.
 *
 * E2E_BASE_URL points at an already running client, e.g. one on another port with its own proxy.
 */
const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:4200';
const port = new URL(baseURL).port || '4200';
// Set by npm for `npm run test:visual:capture` (an env var would not be cross-shell).
const capture = process.env['npm_lifecycle_event'] === 'test:visual:capture';
const inCI = !!process.env['CI'];
// Set by tests/visual/docker.mjs: serve one development build statically instead of `ng serve`.
// Same bundles, quicker to start and to load (see tests/visual/serve-static.mjs).
const staticBuild = process.env['VISUAL_STATIC_BUILD'];

const devServer = {
  command: `npm start -- --host 127.0.0.1 --port ${port}`,
  url: baseURL,
  reuseExistingServer: true,
  timeout: 180 * 1000,
};
const staticServer = {
  ...devServer,
  command:
    `npx ng build --configuration development --output-path ${staticBuild}` +
    ` && node tests/visual/serve-static.mjs ${staticBuild}/browser ${port}`,
  reuseExistingServer: false,
};

const toHaveScreenshot = {
  // No pixel may differ (maxDiffPixels: 0), and a pixel differs once its colour moves by more than
  // `threshold` (pixelmatch's YIQ distance, 0 to 1). Playwright's default, 0.2, let a faint 1px
  // input shadow (3 to 9 of 255 per channel) pass unseen for weeks (PR #51 review, R0.1).
  // 0 is flaky even in one Docker image: dialogs and overlays repaint 1 to 2 of 255 differently
  // from run to run (0.004 to 0.008 on this scale). 0.01 is about 2.6 of 255 in grey: above that
  // noise, below the 3-of-255 shadow.
  // pixelmatch also skips pixels it detects as anti-aliasing (Playwright passes includeAA: false and
  // doesn't expose it), so a 1px line between a darker and a lighter edge can change unseen.
  maxDiffPixels: 0,
  threshold: 0.01,
  animations: 'disabled',
  caret: 'hide',
  scale: 'css',
} as const;

export default defineConfig({
  testDir: './tests',
  forbidOnly: inCI,
  reporter: inCI ? [['list'], ['html', { open: 'never' }]] : 'list',

  use: {
    baseURL,
    trace: 'on-first-retry',
  },

  expect: { toHaveScreenshot },

  // Baselines are Linux-only by design, so the path has no platform suffix.
  // (Not "__screenshots__": client/.gitignore ignores that name.)
  snapshotPathTemplate: '{testDir}/baselines/{testFileName}/{arg}{ext}',

  webServer: capture ? undefined : staticBuild ? staticServer : devServer,

  projects: [
    {
      name: 'e2e',
      testIgnore: ['visual/**', 'a11y/**'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'visual',
      testDir: './tests/visual',
      testIgnore: ['capture/**'],
      retries: 0,
      // All the shots are in one file; without this they would all run on a single worker.
      // Each test has its own page and mocks, so the order does not matter.
      fullyParallel: true,
      // Docker's Chromium has no GPU and paints in software, so each worker keeps a core busy. The
      // default (half the logical cores) took a whole 4-core laptop; 2 leaves room for other work.
      workers: 2,
      // Parallel workers on a Docker shared with other runs can take longer than the default 5s
      // for a page to render. Only the waits get longer; the comparison stays exact. (A project's
      // `expect` replaces the top-level one, so toHaveScreenshot is repeated here.)
      expect: { timeout: 15_000, toHaveScreenshot },
      use: {
        ...devices['Desktop Chrome'],
        locale: 'he-IL',
        timezoneId: 'Asia/Jerusalem',
        contextOptions: { reducedMotion: 'reduce' },
        // The page must never reach the network: the API is mocked and the fonts are served locally.
        serviceWorkers: 'block',
      },
    },
    {
      name: 'a11y',
      testDir: './tests/a11y',
      use: {
        ...devices['Desktop Chrome'],
        locale: 'he-IL',
        timezoneId: 'Asia/Jerusalem',
        contextOptions: { reducedMotion: 'reduce' },
        serviceWorkers: 'block',
      },
    },
    ...(capture ? [{ name: 'capture', testDir: './tests/visual/capture', testMatch: '*.ts' }] : []),
  ],
});
