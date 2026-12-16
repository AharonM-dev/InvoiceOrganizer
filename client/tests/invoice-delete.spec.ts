import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

test('delete an invoice from its screen', async ({ page, seedApi }) => {
  const invoiceNumber = `E2E-DEL-SCREEN-${Date.now()}`;
  const invoiceId = await seedApi.createInvoice(invoiceNumber);

  await loginAsSeedUser(page);
  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.locator('#inv-number')).toHaveValue(invoiceNumber);

  // Delete is in the "⋯" menu of a saved invoice.
  await page.getByRole('button', { name: 'פעולות נוספות' }).click();
  await page.getByRole('menuitem', { name: 'מחק מסמך' }).click();
  const dialog = page.getByRole('dialog', { name: 'מחק מסמך' });
  await expect(dialog).toContainText('המסמך יימחק ולא ייכלל בסכומים');

  const deleted = page.waitForResponse(
    (res) =>
      res.request().method() === 'DELETE' && res.url().endsWith(`/api/invoices/${invoiceId}`),
  );
  await dialog.getByRole('button', { name: 'מחק מסמך' }).click();
  expect((await deleted).status()).toBe(204);

  // Back to the list, where it came from.
  await expect(page).toHaveURL(/\/invoices$/);
  const remaining = await seedApi.get<{ id: number }[]>('/api/invoices');
  expect(remaining.some((inv) => inv.id === invoiceId)).toBe(false);
});
