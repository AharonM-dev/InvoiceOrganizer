import { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

/*
 * A live theme switch with charts on screen. In the UI the theme is only switchable from Settings,
 * where no chart is shown, so the test calls ThemeService.setTheme through Angular's dev-mode
 * debugging API (`window.ng`), the same call the Settings buttons make. The chart state is read
 * from the app-chart instance the same way.
 */

type Theme = 'dark' | 'light';

interface ChartSnapshot {
  /** x-axis tick color (--wf-text-muted), from the chart's resolved options. */
  tickColor: string;
  /** Legend label color (--wf-text-secondary). */
  legendColor: string;
  /** True while app-chart holds the Chart.js instance tagged in the first snapshot. */
  sameInstance: boolean;
}

/** Calls ThemeService.setTheme(theme) in the running app (dev builds only). */
async function setThemeInPlace(page: Page, theme: Theme): Promise<void> {
  await page.evaluate((next) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ng = (window as any).ng;
    const root = document.querySelector('app-root');
    const path: object[] = ng.ɵgetInjectorResolutionPath(ng.getInjector(root));
    for (const injector of path) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const records: Map<any, unknown> | undefined = (injector as any).records;
      const token = records && [...records.keys()].find((k) => /^_?ThemeService$/.test(k?.name));
      if (token) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (injector as any).get(token).setTheme(next);
        return;
      }
    }
    throw new Error('ThemeService not found in the root injector');
  }, theme);
}

/** Reads the chart drawn by the app-chart whose canvas has the given accessible name. */
async function readChart(page: Page, label: string | RegExp): Promise<ChartSnapshot> {
  const canvas = page.getByRole('img', { name: label });
  await expect(canvas).toBeVisible();
  return canvas.evaluate((el) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ng = (window as any).ng;
    const chart = ng.getComponent(el.closest('app-chart')).chart;
    const tagged = chart.__e2eTag === true;
    chart.__e2eTag = true;
    return {
      tickColor: chart.options.scales.x.ticks.color,
      legendColor: chart.options.plugins.legend.labels.color,
      sameInstance: tagged,
    };
  });
}

test('charts on screen recolor in place on a live theme switch', async ({ page, seedApi }) => {
  await seedApi.createInvoice(`E2E-CHART-${Date.now()}`);
  await loginAsSeedUser(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const dashboardTrend = 'מגמת הוצאות חודשית בששת החודשים האחרונים';
  const dark = await readChart(page, dashboardTrend);

  await setThemeInPlace(page, 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await expect
    .poll(async () => (await readChart(page, dashboardTrend)).tickColor)
    .not.toBe(dark.tickColor);
  const light = await readChart(page, dashboardTrend);
  expect(light.sameInstance, 'the same Chart.js instance, updated in place').toBe(true);
  expect(light.legendColor).not.toBe(dark.legendColor);

  // Reports builds its trend style and options separately; switch back to dark with it on screen.
  await page.goto('/reports');
  const reportsTrend = /^מגמת הוצאות — /;
  const before = await readChart(page, reportsTrend);
  expect(before.tickColor).toBe(light.tickColor);

  await setThemeInPlace(page, 'dark');
  await expect
    .poll(async () => (await readChart(page, reportsTrend)).tickColor)
    .toBe(dark.tickColor);
  expect((await readChart(page, reportsTrend)).sameInstance).toBe(true);
});
