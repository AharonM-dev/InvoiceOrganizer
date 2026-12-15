import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

/**
 * Settings → suppliers → edit: the dialog opens with the supplier's values, and the new name,
 * dealer type and default category are saved with PUT. The tax id keeps its leading zero.
 */
test('edit a supplier from settings', async ({ page, seedApi }) => {
  const supplier = await seedApi.createSupplier(`E2E ספק ${Date.now()}`);
  const [category] = await seedApi.get<{ id: number; name: string }[]>('/api/categories');
  const newName = `${supplier.name} (עודכן)`;

  await loginAsSeedUser(page);
  await page.goto('/settings');
  // The tabs answer clicks once the page has rendered; the danger zone is the profile tab's
  // last card (as in tests/visual/support/scenarios.ts).
  await expect(page.getByRole('heading', { name: 'אזור מסוכן' })).toBeVisible();
  await page.getByRole('button', { name: 'ספקים' }).click();
  await page.getByRole('button', { name: `ערוך ${supplier.name}` }).click();

  const dialog = page.getByRole('dialog', { name: 'עריכת ספק' });
  await expect(dialog.getByPlaceholder('לדוגמה: 512345678')).toHaveValue(supplier.taxId);
  await dialog.getByPlaceholder('לדוגמה: חברת א\' בע"מ').fill(newName);
  await dialog.locator('#supplier-dealer-type').selectOption({ label: 'עוסק מורשה' });
  await dialog.locator('#supplier-default-category').selectOption({ label: category.name });

  const updated = page.waitForResponse(
    (res) =>
      res.request().method() === 'PUT' && res.url().endsWith(`/api/suppliers/${supplier.id}`),
  );
  await dialog.getByRole('button', { name: 'שמור ספק' }).click();
  expect((await updated).status()).toBe(200);
  await expect(dialog).toBeHidden();
  await expect(page.locator('.st-list-name', { hasText: newName })).toHaveCount(1);

  const saved = await seedApi.get<{
    name: string;
    taxId: string;
    dealerType: string | null;
    defaultCategoryId: number | null;
  }>(`/api/suppliers/${supplier.id}`);
  expect(saved).toEqual(
    expect.objectContaining({
      name: newName,
      taxId: supplier.taxId,
      dealerType: 'Licensed',
      defaultCategoryId: category.id,
    }),
  );
});
