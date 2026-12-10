import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

test('the theme choice survives a reload and a new page', async ({ page }) => {
  const html = page.locator('html');

  await loginAsSeedUser(page);
  await expect(html).toHaveAttribute('data-theme', 'dark'); // default

  await page.goto('/settings');
  const themes = page.getByRole('group', { name: 'ערכת צבעים' });
  await themes.locator('label', { hasText: 'בהיר' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(themes.getByRole('radio', { name: 'בהיר' })).toBeChecked();

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(themes.getByRole('radio', { name: 'בהיר' })).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');

  await page.goto('/dashboard');
  await expect(html).toHaveAttribute('data-theme', 'light');

  await page.goto('/settings');
  await themes.locator('label', { hasText: 'כהה' }).click();
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
});
