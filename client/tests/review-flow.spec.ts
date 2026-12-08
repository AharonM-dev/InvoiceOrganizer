import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { test, expect } from '@playwright/test';
import { loginAsSeedUser } from './support/seed-user';

/**
 * Upload → "פתח לסקירה" → review screen shows the file → fix a quantity → save →
 * the invoice is in the list with the corrected total.
 *
 * Needs the API running in Development with Extraction:Provider=Fake (the default),
 * so the dev seed user exists and has the supplier the Fake "clean" invoice is matched to.
 */
test('upload, review, correct a quantity and save', async ({ page }) => {
  const invoiceNumber = `E2E-${Date.now()}`;

  await loginAsSeedUser(page);

  // Upload
  await page.goto('/upload');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'e2e-invoice.png',
    mimeType: 'image/png',
    buffer: cleanScenarioPng(),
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
    await page.getByRole('option').first().click();
  }

  // Fake "clean" invoice: 120 × 1 + 250 × 2 + 22.50 × 4 = 710; with the fix 120 × 3 → 950.
  await expect(page.locator('.rv-total-main dd')).toContainText('950.00');

  await page.getByRole('button', { name: 'אשר ושמור' }).click();

  // Saved: the app moves to the invoices list.
  await expect(page).toHaveURL(/\/invoices/, { timeout: 10_000 });
  await page.getByPlaceholder('חיפוש לפי ספק או מספר חשבונית').fill(invoiceNumber);
  const row = page.locator('tr.inv-row', { hasText: invoiceNumber });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.inv-cell-amount')).toHaveText('950.00');
});

/**
 * A small valid PNG. The Fake extractor picks its scenario from SHA-256(file)[0]:
 * even → the "clean" invoice, so the pixel colour is varied until the hash is even.
 */
function cleanScenarioPng(): Buffer {
  for (let seed = 0; ; seed++) {
    const png = solidPng(64, 40, [seed % 256, 120, 200]);
    if (createHash('sha256').update(png).digest()[0] % 2 === 0) return png;
  }
}

function solidPng(width: number, height: number, [r, g, b]: number[]): Buffer {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3).map((_, i) => [r, g, b][i % 3])]);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}
