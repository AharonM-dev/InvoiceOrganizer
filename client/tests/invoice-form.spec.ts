import { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

interface InvoiceDetail {
  id: number;
  status: string;
  hasFile: boolean;
  uploadedDocumentId: number | null;
  categoryId: number | null;
  subtotal: number | null;
  itemsTotal: number;
  items: { name: string; unitPrice: number; quantity: number; categoryId: number | null }[];
}

/** Searches the invoices list (desktop: a table) for one invoice number and returns its row. */
async function findRow(page: Page, invoiceNumber: string) {
  await page.getByRole('searchbox', { name: 'חיפוש חשבוניות' }).fill(invoiceNumber);
  await expect(page).toHaveURL(new RegExp(`[?&]q=${invoiceNumber}`));
  const row = page.locator('tr.inv-row', { hasText: invoiceNumber });
  await expect(row).toHaveCount(1);
  return row;
}

/**
 * Invoices → the capture menu's "הזן ידנית, בלי קובץ" → an invoice without a file, with a default category for its line and a
 * decimal quantity → saved as Approved and listed with the sum of its lines.
 */
test('enter an invoice by hand', async ({ page, seedApi }) => {
  const supplier = await seedApi.createSupplier(`E2E ספק ${Date.now()}`);
  const [category] = await seedApi.get<{ id: number; name: string }[]>('/api/categories');
  const invoiceNumber = `E2E-MAN-${Date.now()}`;
  seedApi.deleteAfterTest(invoiceNumber);

  await loginAsSeedUser(page);
  await page.goto('/invoices');
  await page.getByRole('button', { name: 'עוד דרכים להוסיף חשבונית' }).click();
  await page.getByRole('menuitem', { name: 'הזן ידנית, בלי קובץ' }).click();
  await expect(page).toHaveURL(/\/invoices\/new$/);

  await page.locator('#if-number').fill(invoiceNumber);
  await page.locator('.if-select').click();
  await page.getByRole('option', { name: supplier.name }).click();
  await expect(page.locator('.if-select')).toContainText(supplier.name);

  // The line has no category of its own: it uses the invoice's default category.
  await page.locator('#if-category').selectOption({ label: category.name });
  await page.locator('#if-subtotal').fill('100');
  await page.getByLabel('שם פריט', { exact: true }).fill('נייר צילום');
  await page.getByLabel('מחיר ליחידה', { exact: true }).fill('40');
  await page.getByLabel('כמות', { exact: true }).fill('2.5');

  // 40 × 2.5 = 100, the same as the printed pre-VAT amount: no mismatch warning.
  await expect(page.locator('.if-total-row dd')).toContainText('100.00');
  await expect(page.locator('.if-field-warn')).toBeHidden();

  const created = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/invoices'),
  );
  await page.getByRole('button', { name: 'שמור חשבונית' }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { id } = await response.json();

  await expect(page).toHaveURL(/\/invoices$/);
  const row = await findRow(page, invoiceNumber);
  await expect(row.locator('.inv-cell-amount')).toHaveText('₪100.00');

  const saved = await seedApi.get<InvoiceDetail>(`/api/invoices/${id}`);
  expect(saved).toEqual(
    expect.objectContaining({
      status: 'Approved',
      hasFile: false,
      categoryId: category.id,
      subtotal: 100,
      itemsTotal: 100,
    }),
  );
  expect(saved.items).toEqual([
    expect.objectContaining({ name: 'נייר צילום', unitPrice: 40, quantity: 2.5, categoryId: null }),
  ]);
});

/**
 * Invoices → edit an uploaded invoice: the original file is shown beside the form, a changed
 * quantity is saved, and the invoice keeps its file and its link to the uploaded document.
 */
test('edit an uploaded invoice', async ({ page, seedApi }) => {
  const invoiceNumber = `E2E-EDIT-${Date.now()}`;
  const invoiceId = await seedApi.createInvoice(invoiceNumber);
  const before = await seedApi.get<InvoiceDetail>(`/api/invoices/${invoiceId}`);

  await loginAsSeedUser(page);
  await page.goto('/invoices');
  const row = await findRow(page, invoiceNumber);
  // The whole row opens the invoice.
  await row.locator('.inv-cell-category').click();
  await expect(page).toHaveURL(new RegExp(`/invoices/${invoiceId}$`));

  // The original file is shown next to the fields.
  const image = page.locator('app-document-viewer img');
  await expect(image).toBeVisible();
  await expect(page.locator('#if-number')).toHaveValue(invoiceNumber);

  // Fake "clean" invoice: 120 × 1 + 250 × 2 + 22.50 × 4 = 710; the first line 1 → 3 gives 950.
  await page.getByLabel('כמות', { exact: true }).first().fill('3');
  await page.locator('#if-allocation').fill('123456789');
  await expect(page.locator('.if-total-row dd')).toContainText('950.00');

  const updated = page.waitForResponse(
    (res) => res.request().method() === 'PUT' && res.url().endsWith(`/api/invoices/${invoiceId}`),
  );
  await page.getByRole('button', { name: 'שמור חשבונית' }).click();
  expect((await updated).status()).toBe(200);

  await expect(page).toHaveURL(/\/invoices$/);
  const updatedRow = await findRow(page, invoiceNumber);
  // The list shows the document total including VAT (837.80), not the lines (spec §5.1).
  await expect(updatedRow.locator('.inv-cell-amount')).toHaveText('₪837.80');

  const after = await seedApi.get<InvoiceDetail & { allocationNumber: string | null }>(
    `/api/invoices/${invoiceId}`,
  );
  expect(after.itemsTotal).toBe(950);
  expect(after.allocationNumber).toBe('123456789');
  expect(after.hasFile).toBe(true);
  expect(after.uploadedDocumentId).toBe(before.uploadedDocumentId);
  expect(after.status).toBe(before.status);
});
