import { expect, test } from './support/test';
import { seedUserApi } from './support/api';
import { loginAsSeedUser } from './support/seed-user';

test('delete an invoice from the list', async ({ page, request }) => {
  const invoiceNumber = `E2E-DEL-${Date.now()}`;
  const api = await seedUserApi(request);
  const invoiceId = await api.createInvoice(invoiceNumber);

  await loginAsSeedUser(page);
  await page.goto('/invoices');
  await page.getByPlaceholder('חיפוש לפי ספק או מספר חשבונית').fill(invoiceNumber);
  const row = page.locator('tr.inv-row', { hasText: invoiceNumber });
  await expect(row).toHaveCount(1);

  // Cancel keeps it.
  await row.getByRole('button', { name: 'מחיקה' }).click();
  const dialog = page.getByRole('dialog', { name: 'מחיקת חשבונית' });
  await expect(dialog).toContainText(invoiceNumber);
  await dialog.getByRole('button', { name: 'ביטול' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(1);

  // Confirm deletes it, in the list and on the server.
  await row.getByRole('button', { name: 'מחיקה' }).click();
  const deleted = page.waitForResponse(
    (res) =>
      res.request().method() === 'DELETE' && res.url().endsWith(`/api/invoices/${invoiceId}`),
  );
  await dialog.getByRole('button', { name: 'מחק' }).click();
  expect((await deleted).status()).toBe(204);
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);

  const remaining = await api.get<{ id: number }[]>('/api/invoices');
  expect(remaining.some((inv) => inv.id === invoiceId)).toBe(false);
});
