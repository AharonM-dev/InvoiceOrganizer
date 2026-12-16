import { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

/*
 * The invoices list against the dev API (R6.1): what needs the real search, the real router or a
 * real width. The rest (filters, summary, "עוד 20", states) is in invoices.spec.ts with a mocked API.
 * The seed user's DevSeeder invoices (DEMO-001…) were entered without a file.
 */

interface InvoiceDetail {
  id: number;
  supplierId: number;
  supplierName: string | null;
}

const search = (page: Page) => page.getByRole('searchbox', { name: 'חיפוש חשבוניות' });
const rowOf = (page: Page, invoiceNumber: string) =>
  page.locator('tr.inv-row', { hasText: invoiceNumber });

/** Types a search and waits until the list shows its answer (not the rows of the one before). */
async function searchFor(page: Page, text: string): Promise<void> {
  const answered = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === '/api/invoices/search' &&
      new URL(res.url()).searchParams.get('q') === text,
  );
  await search(page).fill(text);
  expect((await answered).status()).toBe(200);
  await expect(page.locator('.inv-results.is-refreshing')).toHaveCount(0);
}

test('search by number, supplier and amount, across every period', async ({ page, seedApi }) => {
  const invoiceNumber = `E2E-LIST-${Date.now()}`;
  const id = await seedApi.createInvoice(invoiceNumber);
  const invoice = await seedApi.get<InvoiceDetail>(`/api/invoices/${id}`);

  await loginAsSeedUser(page);
  await page.goto('/invoices');

  // The invoice number.
  await searchFor(page, invoiceNumber);
  await expect(page).toHaveURL(new RegExp(`\\?q=${invoiceNumber}$`));
  await expect(rowOf(page, invoiceNumber)).toHaveCount(1);
  await expect(page.locator('tr.inv-row')).toHaveCount(1);

  // The supplier's name: every row is that supplier's.
  await searchFor(page, invoice.supplierName!);
  await expect(rowOf(page, invoiceNumber)).toHaveCount(1);
  for (const name of await page.locator('.inv-row-link').allTextContents()) {
    expect(name.trim()).toBe(invoice.supplierName);
  }

  // The amount: the Fake invoice's total, ₪837.80.
  await searchFor(page, '837.80');
  await expect(page.locator('tr.inv-row').first()).toBeVisible();
  for (const amount of await page.locator('.inv-cell-amount').allTextContents()) {
    expect(amount.trim()).toBe('₪837.80');
  }
});

test("opens filtered from home's link; reload and back keep the filters", async ({
  page,
  seedApi,
}) => {
  const invoiceNumber = `E2E-URL-${Date.now()}`;
  const id = await seedApi.createInvoice(invoiceNumber);
  const invoice = await seedApi.get<InvoiceDetail>(`/api/invoices/${id}`);

  await loginAsSeedUser(page);
  await page.goto(`/invoices?supplierId=${invoice.supplierId}&q=${invoiceNumber}`);
  const chip = page.locator('.inv-active-label', { hasText: invoice.supplierName! });
  await expect(chip).toBeVisible();
  await expect(search(page)).toHaveValue(invoiceNumber);
  await expect(rowOf(page, invoiceNumber)).toHaveCount(1);

  await page.reload();
  await expect(chip).toBeVisible();
  await expect(search(page)).toHaveValue(invoiceNumber);
  await expect(rowOf(page, invoiceNumber)).toHaveCount(1);

  // The row opens the invoice; back returns to the same filtered list.
  await rowOf(page, invoiceNumber).locator('.inv-cell-category').click();
  await expect(page).toHaveURL(new RegExp(`/invoices/${id}$`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`supplierId=${invoice.supplierId}`));
  await expect(chip).toBeVisible();
  await expect(rowOf(page, invoiceNumber)).toHaveCount(1);

  // A value the user doesn't have is dropped quietly: the list loads without it.
  await page.goto('/invoices?supplierId=999999&period=2026-12-02&from=2026-02-30');
  await expect(page).toHaveURL(/\/invoices$/);
  await expect(page.locator('.inv-active')).toHaveCount(0);
  await expect(page.locator('tr.inv-row').first()).toBeVisible();
});

test.describe('widths', () => {
  for (const width of [360, 390]) {
    test(`phone ${width}: two-line rows at least 64 tall, no horizontal scroll`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await loginAsSeedUser(page);
      await page.goto('/invoices?q=DEMO-001');
      const item = page.locator('a.inv-item').first();
      await expect(item).toBeVisible();
      await expect(page.locator('table')).toHaveCount(0);
      await expect(item).toContainText('הוזנה ידנית, אין קובץ');
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(64);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, 'horizontal scroll').toBe(0);

      await page.getByRole('button', { name: 'מסננים' }).click();
      await expect(page.getByRole('dialog', { name: 'סינון החשבוניות' })).toBeVisible();
    });
  }

  test('tablet 768: a table of supplier · date · number · category · total', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await loginAsSeedUser(page);
    await page.goto('/invoices');
    await expect(page.locator('tr.inv-row').first()).toBeVisible();
    await expect(page.locator('thead th')).toHaveText(['ספק', 'תאריך', 'מספר', 'קטגוריה', 'סה״כ']);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, 'horizontal scroll').toBe(0);
  });

  test('desktop: the "מקור" column opens the file only for an invoice that has one', async ({
    page,
    seedApi,
  }) => {
    const invoiceNumber = `E2E-SRC-${Date.now()}`;
    await seedApi.createInvoice(invoiceNumber);

    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAsSeedUser(page);
    await page.goto('/invoices?q=DEMO-001');
    const manual = rowOf(page, 'DEMO-001');
    await expect(manual.locator('.inv-cell-source')).toHaveText('הוזנה ידנית');
    await expect(manual.getByRole('button', { name: 'פתח מקור' })).toHaveCount(0);

    await searchFor(page, invoiceNumber);
    await rowOf(page, invoiceNumber).getByRole('button', { name: 'פתח מקור' }).click();
    const sheet = page.getByRole('dialog', { name: new RegExp(`#${invoiceNumber}`) });
    await expect(sheet.locator('app-document-viewer img')).toBeVisible();
    // The button opens the file, not the invoice.
    await expect(page).toHaveURL(/\/invoices\?q=/);
  });
});
