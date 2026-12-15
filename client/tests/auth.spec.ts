import { expect, test } from './support/test';

test('a signed-out visit to a protected page lands on login', async ({ page }) => {
  await page.goto('/home');

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'ברוך שובך.' })).toBeVisible();
  // The brand reads as the app name; the logo (an SVG since the Soft look) is decorative.
  await expect(page.getByText('Invoice Organizer', { exact: true })).toBeVisible();
  await expect(page.locator('app-brand svg.brand-logo')).toHaveAttribute('aria-hidden', 'true');
});

test('a new user can register, reach home and log out from the avatar menu', async ({
  page,
  request,
}) => {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `e2e-register-${stamp}@invoiceorganizer.test`;
  let token: string | null = null;

  try {
    await page.goto('/register');
    await page.locator('#reg-username').fill(`e2e${stamp}`);
    await page.locator('#reg-email').fill(email);
    await page.locator('#reg-password').fill(`Pw-${stamp}`);
    await page.getByRole('button', { name: 'ליצירת חשבון חינם' }).click();

    // Register shows its success message for 1.5s, then navigates.
    await expect(page.getByText('ההרשמה בוצעה בהצלחה')).toBeVisible();
    token = await page.evaluate(() => JSON.parse(localStorage.getItem('user') ?? '{}').token);
    // Register still navigates to /dashboard, which redirects to /home (D-23).
    await expect(page).toHaveURL(/\/home$/, { timeout: 15_000 });

    await page.getByRole('button', { name: 'תפריט החשבון' }).click();
    await page.getByRole('menuitem', { name: 'יציאה' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId('login-email')).toBeVisible();
  } finally {
    // Delete the account this test registered, so the local database doesn't collect users.
    if (token) {
      const res = await request.delete('/api/account', {
        headers: { Authorization: `Bearer ${token}` },
        data: { email },
      });
      expect(res.ok(), `delete the registered test account (${res.status()})`).toBeTruthy();
    }
  }
});
