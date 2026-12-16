import { expect, test } from './support/test';
import { scenarioPng } from './support/png';
import { loginAsSeedUser } from './support/seed-user';

/**
 * Upload from the top bar → the toast's "פתח" → the invoice screen in "לבדיקה" shows the file → fix a quantity → approve
 * → the invoice is in the list with the printed total.
 *
 * Needs the API running in Development with Extraction:Provider=Fake (the default),
 * so the dev seed user exists and has the supplier the Fake "clean" invoice is matched to.
 */
test('upload, review, correct a quantity and approve', async ({ page, seedApi }) => {
  const invoiceNumber = `E2E-${Date.now()}`;
  seedApi.deleteAfterTest(invoiceNumber);

  await loginAsSeedUser(page);

  // Upload through the capture action in the top bar; it starts on selection.
  await page.goto('/home');
  await page.locator('app-capture-button input[type=file][multiple]').setInputFiles({
    name: 'e2e-invoice.png',
    mimeType: 'image/png',
    buffer: scenarioPng('clean'),
  });

  // The Fake extractor finishes in the background; SignalR then gives the toast its "פתח".
  await page.locator('.wf-toast').getByRole('button', { name: 'פתח' }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/review\/\d+/);
  const reviewUrl = page.url();

  // The original file is shown next to the fields, and the mode is "לבדיקה".
  const image = page.locator('app-document-viewer img');
  await expect(image).toBeVisible();
  expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('app-status-pill', { hasText: 'לבדיקה' })).toBeVisible();
  await expect(page.getByText('הכול תואם')).toBeVisible();

  // A unique invoice number, and the first line's quantity 1 → 3. Categories are optional.
  await page.locator('#inv-number').fill(invoiceNumber);
  await expect(page.locator('app-field', { has: page.locator('#inv-number') })).toContainText(
    'תוקן ידנית',
  );
  await page.getByLabel('כמות', { exact: true }).first().fill('3');

  // Fake "clean" invoice: 120 × 1 + 250 × 2 + 22.50 × 4 = 710; with the fix 120 × 3 → 950.
  // It no longer matches the printed pre-VAT amount: a warning, never a block.
  await expect(page.locator('.if-sum-value')).toContainText('950.00');
  await expect(page.locator('.ip-warnings')).toContainText('אפשר לאשר גם כך');

  const approved = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/ocr/validate'),
  );
  await page.locator('.ip-primary').first().click();
  expect((await approved).status()).toBe(200);

  // Approved: the next document waiting opens, or home after the last one.
  await expect(page).not.toHaveURL(reviewUrl);

  await page.goto('/invoices');
  await page.getByRole('searchbox', { name: 'חיפוש חשבוניות' }).fill(invoiceNumber);
  const row = page.locator('tr.inv-row', { hasText: invoiceNumber });
  await expect(row).toHaveCount(1);
  // The list shows the document total including VAT (837.80), not the lines (spec §5.1).
  await expect(row.locator('.inv-cell-amount')).toHaveText('₪837.80');
});

/**
 * The duplicate warning (D-30 A1): the same supplier and number as a saved invoice warns, with
 * "פתח" to that invoice; another number clears it at once; approving works with it shown.
 */
test('a duplicate of a saved invoice warns, links to it and still approves', async ({
  page,
  seedApi,
}) => {
  const invoiceNumber = `E2E-DUP-${Date.now()}`;
  seedApi.deleteAfterTest(invoiceNumber);
  // Both are the Fake "clean" invoice, matched to the same supplier of the seed user.
  const savedId = await seedApi.createInvoice(invoiceNumber);
  const { documentId } = await seedApi.uploadDocument(`${invoiceNumber}-doc`);

  await loginAsSeedUser(page);
  await page.goto(`/review/${documentId}`);
  const number = page.locator('#inv-number');
  const warnings = page.locator('.ip-warnings');

  await number.fill(invoiceNumber);
  await expect(warnings).toContainText('נראה שהחשבונית כבר נשמרה');
  await expect(warnings.getByRole('link', { name: 'פתח' })).toHaveAttribute(
    'href',
    `/invoices/${savedId}`,
  );

  await number.fill(`${invoiceNumber}-B`);
  await expect(page.getByText('נראה שהחשבונית כבר נשמרה')).toHaveCount(0);

  await number.fill(invoiceNumber);
  await expect(warnings).toContainText('נראה שהחשבונית כבר נשמרה');
  const approved = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/ocr/validate'),
  );
  await page.locator('.ip-primary').first().click();
  expect((await approved).status()).toBe(200);
});

/**
 * "אשר והמשך לבאה" (R5.2), the demo flow: three documents waiting, approved from Home. The first two
 * move on to the next one; the last reads "אשר" and goes home with "אושרה. זו הייתה האחרונה".
 *
 * The real waiting list is narrowed to this test's three documents, so others the seed user has
 * waiting don't change where "next" goes.
 */
test('approve all three waiting from Home, then the last one goes home', async ({
  page,
  seedApi,
}) => {
  const stamp = Date.now();
  const ids: number[] = [];
  for (const letter of ['A', 'B', 'C']) {
    ids.push((await seedApi.uploadDocument(`E2E-NEXT-${letter}-${stamp}`)).documentId);
  }
  for (const id of ids) seedApi.deleteAfterTest(`E2E-NEXT-${id}`);
  await page.route(
    (url) => url.pathname === '/api/documents/waiting',
    async (route) => {
      const res = await route.fetch();
      const items: { id: number }[] = await res.json();
      await route.fulfill({ response: res, json: items.filter((i) => ids.includes(i.id)) });
    },
  );

  await loginAsSeedUser(page);
  await page.goto('/home');
  // Newest upload first: C, then B, then A.
  const [a, b, c] = ids;
  // Home's "מחכה לך" lists them; the newest is first.
  await page.locator(`a[href="/review/${c}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/review/${c}$`));

  for (const [current, next] of [
    [c, b],
    [b, a],
  ]) {
    await page.locator('#inv-number').fill(`E2E-NEXT-${current}`);
    await page.getByRole('button', { name: 'אשר והמשך לבאה' }).first().click();
    await expect(page).toHaveURL(new RegExp(`/review/${next}$`));
  }

  await page.locator('#inv-number').fill(`E2E-NEXT-${a}`);
  await page.getByRole('button', { name: 'אשר', exact: true }).first().click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByText('אושרה. זו הייתה האחרונה')).toBeVisible();
});
