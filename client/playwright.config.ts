import { defineConfig, devices } from '@playwright/test';

/*
 * Projects:
 * - e2e:     functional tests against the real API running in Development (seed user, Fake
 *            extraction provider). `npm run e2e`.
 * - visual:  screenshot tests with a mocked API (tests/visual). The baselines are rendered in the
 *            official Playwright Linux image, so run them in Docker: `npm run test:visual:docker`.
 * - a11y:    axe-core report per page and app theme, with the visual suite's mocked API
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

export default defineConfig({
  testDir: './tests',
  forbidOnly: inCI,
  reporter: inCI ? [['list'], ['html', { open: 'never' }]] : 'list',

  use: {
    baseURL,
    trace: 'on-first-retry',
  },

  expect: {
    toHaveScreenshot: {
      // Exact match: the baselines and the runs come from the same Docker image.
      maxDiffPixels: 0,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },

  // Baselines are Linux-only by design, so the path has no platform suffix.
  // (Not "__screenshots__": client/.gitignore ignores that name.)
  snapshotPathTemplate: '{testDir}/baselines/{testFileName}/{arg}{ext}',

  webServer: capture
    ? undefined
    : {
        command: `npm start -- --host 127.0.0.1 --port ${port}`,
        url: baseURL,
        reuseExistingServer: true,
        timeout: 180 * 1000,
      },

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
