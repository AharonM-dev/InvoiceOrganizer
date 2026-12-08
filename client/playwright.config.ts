import { defineConfig, devices } from '@playwright/test';

// The e2e tests need the API running in Development (seed user, Fake extraction provider).
// E2E_BASE_URL points at an already running client, e.g. one on another port with its own proxy.
const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:4200';
const port = new URL(baseURL).port || '4200';

export default defineConfig({
  testDir: './tests',

  use: {
    baseURL,
    trace: 'on-first-retry',
  },

  webServer: {
    command: `npm start -- --host 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120 * 1000,
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
