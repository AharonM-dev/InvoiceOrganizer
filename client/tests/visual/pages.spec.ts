import { Page, expect, test } from '@playwright/test';
import { mockApp } from './support/mock-api';
import { Combo, SCENARIOS, Scenario, VIEWPORTS, combosFor } from './support/scenarios';
import { fitViewportToContent, settle } from './support/stable';

/*
 * Visual regression matrix: every scenario (routed page or state) × viewport (see COMBOS). The API
 * is mocked from captured fixtures and the clock is frozen, so a diff means the rendering changed. Baselines are rendered in the Playwright Docker
 * image: `npm run test:visual:docker` (compare) and `npm run test:visual:update` (re-baseline).
 */

/** Renders a scenario at a combo's viewport and compares it with that combo's baseline. */
async function shoot(
  page: Page,
  scenario: Scenario,
  combo: Combo,
  colorScheme: 'light' | 'dark' = 'light',
): Promise<void> {
  await page.setViewportSize(VIEWPORTS[combo.viewport]);
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
  const log = await mockApp(page, { auth: scenario.auth, overrides: scenario.overrides });

  await page.goto(scenario.path);
  await scenario.ready(page);
  await settle(page);

  if (scenario.open) {
    await scenario.open(page);
    await settle(page);
  } else {
    await fitViewportToContent(page);
  }

  await expect(page).toHaveScreenshot([scenario.name, `${combo.name}.png`], {
    fullPage: !scenario.open,
  });

  expect(log.unmatched, 'API requests without a fixture').toEqual([]);
  expect(log.blocked, 'requests that tried to leave the dev server').toEqual([]);
}

for (const scenario of SCENARIOS) {
  test.describe(scenario.name, () => {
    for (const combo of combosFor(scenario)) {
      test(combo.name, async ({ page }) => {
        test.skip(!!scenario.skip, scenario.skip);
        await shoot(page, scenario, combo);
      });
    }
  });
}

/*
 * The app is light only (G3-05): a dark OS must render the same pixels. The invoice screen with
 * warnings has native selects, a date field and the warning colours, where a dark colour scheme
 * would show first. It is compared with the light baseline and never written: under
 * --update-snapshots it is skipped, so a dark render cannot replace the light baseline.
 */
const DARK_SCENARIO = 'invoice-review-warnings';
test(`dark OS renders the light ${DARK_SCENARIO}`, async ({ page }, testInfo) => {
  test.skip(
    testInfo.config.updateSnapshots === 'all' || testInfo.config.updateSnapshots === 'changed',
    'compares with the light baseline only',
  );
  const scenario = SCENARIOS.find((s) => s.name === DARK_SCENARIO);
  if (!scenario) throw new Error(`The dark-OS test needs the ${DARK_SCENARIO} scenario`);
  // A skipped scenario may have no baseline, and comparing would then write the dark render as one.
  test.skip(!!scenario.skip, scenario.skip);
  const desktop = combosFor(scenario).find((c) => c.viewport === 'desktop');
  if (!desktop) throw new Error(`The dark-OS test needs ${DARK_SCENARIO} at desktop width`);
  await shoot(page, scenario, desktop, 'dark');
});
