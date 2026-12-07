import { test, expect } from '@playwright/test';

test('user can login', async ({ page }) => {
  await page.goto('/login');

  await page.getByTestId('login-email').fill('admin@test.com');
  await page.getByTestId('login-password').fill('password');
  await page.getByTestId('login-submit').click();

  await expect(page).toHaveURL(/dashboard|invoices|upload/);
});