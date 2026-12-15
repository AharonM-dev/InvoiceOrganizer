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

/**
 * The same modal on the invoice form (and on review, which passes the same inputs): still a centred
 * dialog at every width, with no dealer-type field, and the new supplier is selected.
 */
test('add a supplier from the invoice form', async ({ page }) => {
  const name = `E2E ספק מטופס ${Date.now()}`;
  const taxId = String(Date.now() % 1_000_000_000).padStart(9, '1');

  await loginAsSeedUser(page);
  await page.goto('/invoices/new');
  await page.getByRole('button', { name: 'ספק חדש' }).click();

  const dialog = page.getByRole('dialog', { name: 'הוספת ספק חדש' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('dialog.wf-sheet[open]')).toHaveCount(0);
  await expect(dialog.locator('#supplier-dealer-type')).toHaveCount(0);
  await dialog.getByPlaceholder('לדוגמה: חברת א\' בע"מ').fill(name);
  await dialog.getByPlaceholder('לדוגמה: 512345678').fill(taxId);

  const created = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/suppliers'),
  );
  await dialog.getByRole('button', { name: 'שמור ספק' }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const supplier = await response.json();
  expect(supplier.dealerType).toBeNull();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.if-select')).toContainText(name);

  // Created through the UI, so not by seedApi: delete it here.
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('user')!).token);
  const removed = await page.request.delete(`/api/suppliers/${supplier.id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(removed.status()).toBe(204);
});
