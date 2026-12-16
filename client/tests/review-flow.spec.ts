import { expect, test } from './support/test';
import { scenarioPng } from './support/png';
import { loginAsSeedUser } from './support/seed-user';

/**
 * Upload → "פתח לסקירה" → review screen shows the file → fix a quantity → save →
 * the invoice is in the list with the corrected total.
 *
 * Needs the API running in Development with Extraction:Provider=Fake (the default),
 * so the dev seed user exists and has the supplier the Fake "clean" invoice is matched to.
 */
test('upload, review, correct a quantity and save', async ({ page, seedApi }) => {
  const invoiceNumber = `E2E-${Date.now()}`;
  seedApi.deleteAfterTest(invoiceNumber);

  await loginAsSeedUser(page);

  // Upload
  await page.goto('/upload');
  await page.locator('main input[type="file"]').setInputFiles({
    name: 'e2e-invoice.png',
    mimeType: 'image/png',
    buffer: scenarioPng('clean'),
  });
  await page.getByRole('button', { name: 'העלה 1 קובץ' }).click();

  // The Fake extractor finishes in the background; SignalR then shows the review button.
  await page.getByRole('button', { name: 'פתח לסקירה' }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/review\/\d+/);

  // The original file is shown next to the fields.
  const image = page.locator('app-document-viewer img');
  await expect(image).toBeVisible();
  expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  // Review: unique invoice number, quantity of the first line 1 → 3, a category for every line.
  await page.locator('#rv-number').fill(invoiceNumber);
  await page.locator('.rv-input-qty').first().fill('3');

  const categorySelects = page.locator('.rv-item-cat p-select');
  const lines = await categorySelects.count();
  expect(lines).toBe(3);
  for (let i = 0; i < lines; i++) {
    await categorySelects.nth(i).click();
    // Scoped to the p-select overlay: the native selects of the document details have options too.
    await page.locator('.p-select-overlay').getByRole('option').first().click();
  }

  // Fake "clean" invoice: 120 × 1 + 250 × 2 + 22.50 × 4 = 710; with the fix 120 × 3 → 950.
  await expect(page.locator('.rv-total-main dd')).toContainText('950.00');

  await page.getByRole('button', { name: 'אשר ושמור' }).click();

  // Saved: the app moves to the invoices list.
  await expect(page).toHaveURL(/\/invoices/, { timeout: 10_000 });
  await page.getByRole('searchbox', { name: 'חיפוש חשבוניות' }).fill(invoiceNumber);
  const row = page.locator('tr.inv-row', { hasText: invoiceNumber });
  await expect(row).toHaveCount(1);
  // The list shows the document total including VAT (837.80), not the lines (spec §5.1).
  await expect(row.locator('.inv-cell-amount')).toHaveText('₪837.80');
});
