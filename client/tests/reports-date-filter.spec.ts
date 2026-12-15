import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

/** Reports → pick 1st of this month .. today in the range picker → KPIs and trend follow the range. */
test('reports date range filter', async ({ page }) => {
  test.skip(true, 'Reports redirects to /home since R3 (D-23); R8.1 deletes the page.');
  const today = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // Same formatting as the trend title in reports.ts.
  const dmy = (d: Date) =>
    d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const from = new Date(today.getFullYear(), today.getMonth(), 1);

  await loginAsSeedUser(page);
  await page.goto('/reports');
  const totalKpi = page.locator('.rp-kpi-row app-kpi-card').first();
  await expect(totalKpi).toContainText('כל התקופה');

  // Range mode: first click = start, second click = end. Days of this month only.
  await page.locator('.rp-date p-datepicker input').click();
  const day = (n: number) =>
    page
      .locator('.p-datepicker-calendar td:not(.p-datepicker-other-month)')
      .getByText(String(n), { exact: true });
  const filtered = page.waitForResponse((res) =>
    res.url().includes(`/api/invoices?fromDate=${ymd(from)}&toDate=${ymd(today)}`),
  );
  await day(from.getDate()).click();
  await day(today.getDate()).click();
  // Expected total: the invoices the page itself received for the range. (Other e2e tests add
  // invoices to this month in parallel, so a total read before this point can be stale.)
  // The KPI sums the server's amount (the document total) of approved invoices only.
  const inRange: { status: string; amount: number }[] = await (await filtered).json();
  const expectedTotal = Math.round(
    inRange.filter((inv) => inv.status === 'Approved').reduce((sum, inv) => sum + inv.amount, 0),
  );

  await expect(
    page.getByRole('heading', { name: `מגמת הוצאות — ${dmy(from)} עד ${dmy(today)}` }),
  ).toBeVisible();
  await expect(totalKpi).toContainText('בטווח שנבחר');
  await expect(totalKpi.locator('.kpi-card-value')).toHaveText(
    `₪${expectedTotal.toLocaleString('en-US')}`,
  );

  // Clearing goes back to all time.
  await page.keyboard.press('Escape');
  await page.getByTitle('נקה טווח').click();
  await expect(totalKpi).toContainText('כל התקופה');
  await expect(page.getByRole('heading', { name: /תצוגה חודשי/ })).toBeVisible();
});
