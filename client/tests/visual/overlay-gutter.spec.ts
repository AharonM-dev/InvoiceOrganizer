import { Page, expect, test } from '@playwright/test';
import { mockApp } from './support/mock-api';
import { SCENARIOS, VIEWPORTS, ViewportName } from './support/scenarios';
import { settle } from './support/stable';

/*
 * PrimeNG sets the overlay's margin-top from --p-anchor-gutter, which it finds by walking the
 * stylesheets (getCSSVariableByRegex). Under cssLayer it only finds the unlayered rule in
 * index.html; without it an overlay below its field gets no gap. An overlay that opens upwards
 * gets -2px either way (PrimeNG's fallback).
 */
async function overlayMarginTop(
  page: Page,
  scenarioName: string,
  viewport: ViewportName,
  panel: string,
): Promise<string> {
  const scenario = SCENARIOS.find((s) => s.name === scenarioName)!;
  await page.setViewportSize(VIEWPORTS[viewport]);
  await mockApp(page, { theme: 'light', auth: scenario.auth, overrides: scenario.overrides });
  await page.goto(scenario.path);
  await scenario.ready(page);
  await settle(page);
  await scenario.open!(page);
  // PrimeNG positions the overlay container: the nearest ancestor of the panel with an inline top.
  return page
    .locator(panel)
    .first()
    .evaluate((el) => {
      let node: HTMLElement | null = el as HTMLElement;
      while (node && !node.style.top) node = node.parentElement;
      return node?.style.marginTop ?? '';
    });
}

test('the Reports datepicker opens 2px below its field', async ({ page }) => {
  expect(await overlayMarginTop(page, 'reports-datepicker', 'desktop', '.p-datepicker-panel')).toBe(
    '2px',
  );
});

test('the Review supplier select opens 2px below its field on mobile', async ({ page }) => {
  expect(
    await overlayMarginTop(page, 'review-supplier-select', 'mobile', '.p-select-overlay'),
  ).toBe('2px');
});

test('the Review supplier select opens 2px above its field on desktop', async ({ page }) => {
  expect(
    await overlayMarginTop(page, 'review-supplier-select', 'desktop', '.p-select-overlay'),
  ).toBe('calc(-2px)');
});
