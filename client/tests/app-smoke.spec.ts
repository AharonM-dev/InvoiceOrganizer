import { test, expect } from '@playwright/test';

test('app opens successfully', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('app-root')).toBeVisible();
});