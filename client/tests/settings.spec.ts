import { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

/**
 * Settings, one screen (R7.1), against the dev API as the seed user: the profile name reaches the
 * avatar, the reporting period saves on choice, and on a phone the section links, the sheets and
 * the touch targets. Whatever a test changes on the seed user it puts back.
 */

async function profileRequest(page: Page, method: 'GET' | 'PUT', data?: object) {
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('user')!).token);
  const res = await page.request.fetch('/api/account/profile', {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(res.ok(), `${method} profile`).toBeTruthy();
  return res.json();
}

test('a saved username shows in the avatar, and the budget is sent unchanged', async ({ page }) => {
  await loginAsSeedUser(page);
  const before = await profileRequest(page, 'GET');
  const newName = `${before.username} E2E`;
  try {
    await page.goto('/settings');
    const username = page.locator('#set-username');
    await expect(username).toHaveValue(before.username);
    await username.fill(newName);

    const saved = page.waitForRequest(
      (req) => req.method() === 'PUT' && req.url().endsWith('/api/account/profile'),
    );
    await page.getByRole('button', { name: 'שמור שינויים' }).click();
    expect((await saved).postDataJSON()).toEqual({ username: newName, budget: before.budget });
    await expect(page.getByText('הפרופיל נשמר')).toBeVisible();

    await page.getByRole('button', { name: 'תפריט החשבון' }).click();
    await expect(page.locator('.shell-who-name').first()).toHaveText(newName);
  } finally {
    await profileRequest(page, 'PUT', { username: before.username, budget: before.budget });
  }
});

test('the reporting period saves on choice and is selected on the next load', async ({ page }) => {
  await loginAsSeedUser(page);
  const before = await profileRequest(page, 'GET');
  const other = before.reportingPeriod === 'Month' ? 'חודשיים' : 'חודש';
  try {
    await page.goto('/settings');
    const option = page.getByRole('radio', { name: other });
    const saved = page.waitForResponse(
      (res) => res.request().method() === 'PUT' && res.url().endsWith('/api/account/profile'),
    );
    // On a desktop the radio is visually hidden inside the segmented control: click its label.
    await page.locator('#st-period label', { hasText: other }).click();
    await expect(option).toBeChecked();
    expect((await saved).status()).toBe(200);
    await expect(page.getByText('תקופת הדיווח עודכנה')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('radio', { name: other })).toBeChecked();
    const after = await profileRequest(page, 'GET');
    expect(after.budget).toBe(before.budget);
  } finally {
    await profileRequest(page, 'PUT', {
      username: before.username,
      budget: before.budget,
      reportingPeriod: before.reportingPeriod,
    });
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('section links scroll to their sections, edits and confirmations are sheets, targets are 44px', async ({
    page,
    seedApi,
  }) => {
    const supplier = await seedApi.createSupplier(`E2E ספק טלפון ${Date.now()}`);
    await loginAsSeedUser(page);
    await page.goto('/settings');

    // The section links: the heading comes into view below the fixed bar, and takes focus.
    await page.getByRole('link', { name: 'קטגוריות' }).click();
    const heading = page.getByRole('heading', { name: 'קטגוריות', level: 2 });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    const bar = await page.locator('app-shell-header').boundingBox();
    await expect
      .poll(async () => (await heading.boundingBox())!.y)
      .toBeGreaterThan(bar!.y + bar!.height);

    // Every button, link and option row is at least 44px tall.
    const small = await page.locator('app-settings').evaluate((root) =>
      Array.from(root.querySelectorAll<HTMLElement>('button, a, label.st-period-option'))
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({
          text: (el.getAttribute('aria-label') ?? el.textContent)!.trim(),
          box: el.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.height < 44 || box.width < 44)
        .map(({ text }) => text),
    );
    expect(small).toEqual([]);

    // The row's "⋯" opens a sheet; "ערוך" opens the edit as a sheet.
    const trigger = page.getByRole('button', { name: `פעולות עבור ${supplier.name}` });
    await trigger.click();
    await page.locator('dialog.wf-sheet[open] .wf-sheet-action', { hasText: 'ערוך' }).click();
    const edit = page.getByRole('dialog', { name: 'עריכת ספק' });
    await expect(edit).toBeVisible();
    await expect(page.locator('dialog.wf-sheet[open]')).toHaveCount(1);
    await edit.getByRole('button', { name: 'ביטול' }).click();
    await expect(edit).toBeHidden();
    await expect(trigger).toBeFocused();

    // "מחק" asks in a sheet, the dangerous action last; cancelling deletes nothing.
    await trigger.click();
    await page.locator('dialog.wf-sheet[open] .wf-sheet-action', { hasText: 'מחק' }).click();
    const confirm = page.getByRole('dialog', { name: 'מחיקת ספק' });
    await expect(confirm).toBeVisible();
    await expect(confirm.locator('.confirm-sheet-actions button').last()).toHaveText(/מחק ספק/);
    await confirm.getByRole('button', { name: 'ביטול' }).click();
    await expect(confirm).toBeHidden();
    await expect(trigger).toBeFocused();

    // Confirmed: the row goes.
    await trigger.click();
    await page.locator('dialog.wf-sheet[open] .wf-sheet-action', { hasText: 'מחק' }).click();
    await confirm.getByRole('button', { name: 'מחק ספק' }).click();
    await expect(trigger).toHaveCount(0);
    // Its "⋯" is gone: focus goes to the list's heading.
    await expect(page.getByRole('heading', { name: 'ספקים', level: 2 })).toBeFocused();
  });
});
