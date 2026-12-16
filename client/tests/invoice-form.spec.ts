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
  total: number | null;
  itemsTotal: number;
  fieldSources: Record<string, string> | null;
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
 * Invoices → the capture menu's "הזן ידנית, בלי קובץ" → an invoice without a file, with a default
 * category for its line and a decimal quantity → created on the first save; the screen becomes the
 * saved invoice, and the list shows it with the sum of its lines.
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
  await expect(page.getByText('הוזנה ידנית, אין קובץ')).toBeVisible();

  // The supplier list has a filter (p-select).
  await page.locator('#inv-supplier').click();
  await page.locator('.p-select-overlay input').fill(supplier.name);
  await page.locator('.p-select-overlay').getByRole('option', { name: supplier.name }).click();
  await expect(page.locator('#inv-supplier')).toHaveText(supplier.name);
  await page.locator('#inv-number').fill(invoiceNumber);

  // The line has no category of its own: it uses the invoice's default category.
  await page.locator('#inv-category').selectOption({ label: category.name });
  await page.locator('#inv-subtotal').fill('100');
  await page.getByRole('button', { name: 'הוסף שורה' }).click();
  await expect(page.getByLabel('שם פריט', { exact: true })).toBeFocused();
  await page.getByLabel('שם פריט', { exact: true }).fill('נייר צילום');
  await page.getByLabel('מחיר ליחידה', { exact: true }).fill('40');
  await page.getByLabel('כמות', { exact: true }).fill('2.5');

  // 40 × 2.5 = 100, the same as the printed pre-VAT amount: no warning.
  await expect(page.locator('.if-sum-value')).toContainText('100.00');
  await expect(page.locator('.if-sum-ok')).toBeVisible();

  const created = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/invoices'),
  );
  await page.getByRole('button', { name: 'שמור' }).first().click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { id } = await response.json();

  // The screen is now the saved invoice; nothing changed, so "שמור" is gone.
  await expect(page).toHaveURL(new RegExp(`/invoices/${id}$`));
  await expect(page.locator('app-status-pill', { hasText: 'מאושרת' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'שמור' })).toHaveCount(0);

  await page.goto('/invoices');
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
      fieldSources: null,
    }),
  );
  expect(saved.items).toEqual([
    expect.objectContaining({ name: 'נייר צילום', unitPrice: 40, quantity: 2.5, categoryId: null }),
  ]);
});

/** Lines are optional (D-29): an invoice with no lines saves with its total. */
test('enter an invoice by hand with no lines', async ({ page, seedApi }) => {
  const invoiceNumber = `E2E-NOLINES-${Date.now()}`;
  seedApi.deleteAfterTest(invoiceNumber);

  await loginAsSeedUser(page);
  await page.goto('/invoices/new');
  const supplierName = `E2E ספק חדש ${Date.now()}`;
  await page.locator('#inv-supplier-name').fill(supplierName);
  // Manual entry's button is "שמור", and the hint says so (T-8 rr).
  await expect(page.getByText('ספק חדש · יישמר כשתשמור')).toBeVisible();
  await page.locator('#inv-number').fill(invoiceNumber);
  await page.locator('#inv-total').fill('59');

  const created = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/invoices'),
  );
  await page.getByRole('button', { name: 'שמור' }).first().click();
  expect((await created).status()).toBe(201);
  const { id } = await (await created).json();

  // The supplier was created with it (D-8: no supplier dialog; it replaces the dialog test that
  // was in supplier-edit.spec.ts), and the saved invoice shows it.
  await expect(page).toHaveURL(new RegExp(`/invoices/${id}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(supplierName);
  const suppliers = await seedApi.get<{ id: number; name: string }[]>('/api/suppliers');
  const supplier = suppliers.find((s) => s.name === supplierName);
  expect(supplier, 'the new supplier exists').toBeTruthy();

  const saved = await seedApi.get<InvoiceDetail & { supplierId: number | null }>(
    `/api/invoices/${id}`,
  );
  expect(saved.total).toBe(59);
  expect(saved.items).toEqual([]);
  expect(saved.supplierId).toBe(supplier!.id);

  // Created through the UI, so not by seedApi: delete it here, after its invoice.
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('user')!).token);
  const headers = { Authorization: `Bearer ${token}` };
  expect((await page.request.delete(`/api/invoices/${id}`, { headers })).status()).toBe(204);
  expect((await page.request.delete(`/api/suppliers/${supplier!.id}`, { headers })).status()).toBe(
    204,
  );
});

/**
 * An uploaded invoice in "שמורה": the original file beside the fields, the marks from the document,
 * "שמור" only once something changed; the invoice keeps its file and its link to the document.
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

  await expect(page.locator('app-document-viewer img')).toBeVisible();
  await expect(page.locator('#inv-number')).toHaveValue(invoiceNumber);
  // The number was changed from the one read when it was saved; the total wasn't.
  await expect(page.locator('app-field', { has: page.locator('#inv-number') })).toContainText(
    'תוקן ידנית',
  );
  await expect(page.locator('app-field', { has: page.locator('#inv-total') })).toContainText(
    'מהמסמך',
  );
  await expect(page.getByRole('button', { name: 'שמור' })).toHaveCount(0);

  // Fake "clean" invoice: 120 × 1 + 250 × 2 + 22.50 × 4 = 710; the first line 1 → 3 gives 950.
  await page.getByLabel('כמות', { exact: true }).first().fill('3');
  await page.locator('#inv-allocation').fill('123456789');
  await expect(page.locator('.if-sum-value')).toContainText('950.00');

  const updated = page.waitForResponse(
    (res) => res.request().method() === 'PUT' && res.url().endsWith(`/api/invoices/${invoiceId}`),
  );
  await page.getByRole('button', { name: 'שמור' }).first().click();
  expect((await updated).status()).toBe(200);

  // Saved: it stays, and "שמור" goes until the next change.
  await expect(page).toHaveURL(new RegExp(`/invoices/${invoiceId}$`));
  await expect(page.getByRole('button', { name: 'שמור' })).toHaveCount(0);

  await page.goto('/invoices');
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
