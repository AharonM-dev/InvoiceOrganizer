import { expect, test } from './support/test';
import { seedUserApi } from './support/api';
import { loginAsSeedUser } from './support/seed-user';

// The 409 itself is expected; the browser logs every failed response as a console error.
test.use({
  allowedConsoleErrors: [/Failed to load resource: the server responded with a status of 409/],
});

/**
 * Settings → categories → add a name that already exists: the dialog stays open with the banner,
 * its buttons stay usable, and there is no NG0100 (fixed in PR #10, guarded by the console guard).
 */
test('adding a duplicate category shows the banner, without console errors', async ({
  page,
  request,
}) => {
  const api = await seedUserApi(request);
  const [existing] = await api.get<{ name: string }[]>('/api/categories');

  await loginAsSeedUser(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'קטגוריות' }).click();
  await page.getByRole('button', { name: 'הוסף קטגוריה' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('לדוגמה: מזון, תחבורה').fill(existing.name);
  const conflict = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/categories'),
  );
  await dialog.getByRole('button', { name: 'שמור קטגוריה' }).click();
  expect((await conflict).status()).toBe(409);

  await expect(dialog.locator('.wf-modal-banner')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'שמור קטגוריה' })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'ביטול' })).toBeEnabled();

  await dialog.getByRole('button', { name: 'ביטול' }).click();
  await expect(dialog).toBeHidden();
});
