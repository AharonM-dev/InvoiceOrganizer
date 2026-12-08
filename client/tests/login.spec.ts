import { test, expect } from '@playwright/test';
import { loginAsSeedUser } from './support/seed-user';

test('the dev seed user can log in', async ({ page }) => {
  await loginAsSeedUser(page);

  await expect(page.locator('app-root')).toBeVisible();
});
