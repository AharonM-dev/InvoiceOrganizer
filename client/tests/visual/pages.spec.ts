import { expect, test } from '@playwright/test';
import { mockApp } from './support/mock-api';
import { COMBOS, SCENARIOS, VIEWPORTS } from './support/scenarios';
import { fitViewportToContent, settle } from './support/stable';

/*
 * Visual regression matrix: every scenario (routed page or state) × viewport × app theme × OS
 * colour scheme (trimmed, see COMBOS). The API is mocked from captured fixtures and the clock is
 * frozen, so a diff means the rendering changed. Baselines are rendered in the Playwright Docker
 * image: `npm run test:visual:docker` (compare) and `npm run test:visual:update` (re-baseline).
 */
for (const scenario of SCENARIOS) {
  test.describe(scenario.name, () => {
    for (const combo of COMBOS) {
      if (scenario.only && !scenario.only(combo)) continue;

      test(combo.name, async ({ page }) => {
        test.skip(!!scenario.skip, scenario.skip);
        await page.setViewportSize(VIEWPORTS[combo.viewport]);
        await page.emulateMedia({ colorScheme: combo.os, reducedMotion: 'reduce' });
        const log = await mockApp(page, {
          theme: combo.app,
          auth: scenario.auth,
          overrides: scenario.overrides,
        });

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
      });
    }
  });
}
