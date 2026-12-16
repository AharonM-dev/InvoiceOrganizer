import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

/**
 * Settings → suppliers → ⋯ → ערוך: the dialog opens with the supplier's values, and the new name
 * and default category are saved with PUT. The tax id keeps its leading zero. The form has no
 * dealer-type field any more (G2-08), and the stored value goes back unchanged (dropped in R8.2).
 */
test('edit a supplier from settings', async ({ page, seedApi }) => {
  const supplier = await seedApi.createSupplier(`E2E ספק ${Date.now()}`);
  const [category] = await seedApi.get<{ id: number; name: string }[]>('/api/categories');
  const newName = `${supplier.name} (עודכן)`;

  await loginAsSeedUser(page);
  // A stored dealer type, set as the signed-in user (the form can no longer set one).
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('user')!).token);
  const stored = await page.request.put(`/api/suppliers/${supplier.id}`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: supplier.name, taxId: supplier.taxId, dealerType: 'Licensed' },
  });
  expect(stored.ok(), 'set a stored dealer type').toBeTruthy();

  await page.goto('/settings');
  // Settings is one screen: click once its last section has rendered (as settingsReady in
  // tests/visual/support/scenarios.ts does).
  await expect(page.getByRole('heading', { name: 'מחיקת חשבון' })).toBeVisible();
  await page.getByRole('button', { name: `פעולות עבור ${supplier.name}` }).click();
  await page.getByRole('menuitem', { name: 'ערוך' }).click();

  const dialog = page.getByRole('dialog', { name: 'עריכת ספק' });
  await expect(dialog.getByPlaceholder('לדוגמה: 512345678')).toHaveValue(supplier.taxId);
  await expect(dialog.locator('#supplier-dealer-type')).toHaveCount(0);
  await dialog.getByPlaceholder('לדוגמה: חברת א\' בע"מ').fill(newName);
  await dialog.locator('#supplier-default-category').selectOption({ label: category.name });

  const updated = page.waitForResponse(
    (res) =>
      res.request().method() === 'PUT' && res.url().endsWith(`/api/suppliers/${supplier.id}`),
  );
  await dialog.getByRole('button', { name: 'שמור ספק' }).click();
  expect((await updated).status()).toBe(200);
  await expect(dialog).toBeHidden();

  // The row shows the new name and its default category.
  const row = page.locator('#st-suppliers tr', { hasText: newName });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(category.name);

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
