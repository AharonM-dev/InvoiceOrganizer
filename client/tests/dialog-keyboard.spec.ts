import { Locator, Page } from '@playwright/test';
import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

/**
 * Keyboard and busy behaviour of the wf-dialog dialogs (FRONTEND_DESIGN_PLAN.md 4.4, and the
 * invoice file sheet of 4.5):
 * - focus starts inside, and Tab / Shift+Tab never leave the dialog (the page is inert);
 * - Esc closes an idle dialog and focus returns to the button that opened it;
 * - while the action's request runs, Esc does nothing and the dialog stays open.
 */

/** Holds the matching requests until `release()`; then `then` decides (default: send it on). */
async function holdRequests(
  page: Page,
  method: string,
  path: RegExp,
  then: (route: Parameters<Parameters<Page['route']>[1]>[0]) => Promise<void> = (route) =>
    route.continue(),
): Promise<{ release: () => void }> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => path.test(url.pathname),
    async (route) => {
      if (route.request().method() !== method) return route.fallback();
      await gate;
      await then(route);
    },
  );
  return { release };
}

const isOpen = (dialog: Locator) => dialog.evaluate((d: HTMLDialogElement) => d.open);
const hasFocus = (dialog: Locator) => dialog.evaluate((d) => d.contains(document.activeElement));

/** Tab and Shift+Tab around the whole dialog (one more step than it has stops): focus stays in. */
async function expectFocusTrapped(page: Page, dialog: Locator): Promise<void> {
  expect(await hasFocus(dialog), 'initial focus is inside the dialog').toBe(true);
  const stops = await dialog
    .locator('button:not([disabled]), input:not([disabled]), [tabindex="0"]')
    .count();
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i <= stops; i++) {
      await page.keyboard.press(key);
      expect(await hasFocus(dialog), `${key} #${i + 1} stays inside the dialog`).toBe(true);
    }
  }
}

/** Esc while busy: give a close a frame to land, then check the dialog is still open. */
async function expectEscapeIgnored(page: Page, dialog: Locator): Promise<void> {
  await page.keyboard.press('Escape');
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  expect(await isOpen(dialog), 'Esc while busy leaves the dialog open').toBe(true);
}

test('invoice delete: focus stays inside, Esc closes and returns focus, not while deleting', async ({
  page,
  seedApi,
}) => {
  const invoiceNumber = `E2E-KBD-${Date.now()}`;
  await seedApi.createInvoice(invoiceNumber);

  await loginAsSeedUser(page);
  await page.goto('/invoices');
  await page.getByPlaceholder('חיפוש לפי ספק או מספר חשבונית').fill(invoiceNumber);
  const row = page.locator('tr.inv-row', { hasText: invoiceNumber });
  const trigger = row.getByRole('button', { name: 'מחיקה' });
  const dialog = page.getByRole('dialog', { name: 'מחיקת חשבונית' });

  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'מחק' })).toBeFocused();
  await expectFocusTrapped(page, dialog);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(row).toHaveCount(1);

  const { release } = await holdRequests(page, 'DELETE', /^\/api\/invoices\/\d+$/);
  await trigger.click();
  await dialog.getByRole('button', { name: 'מחק' }).click();
  await expect(dialog.getByRole('button', { name: 'ביטול' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'סגור', exact: true })).toBeDisabled();
  await expectEscapeIgnored(page, dialog);

  release();
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
});

test('invoice file sheet: keyboard open, focus stays inside, Esc / close button / backdrop close and return focus', async ({
  page,
  seedApi,
}) => {
  const invoiceNumber = `E2E-SHEET-${Date.now()}`;
  await seedApi.createInvoice(invoiceNumber);

  await loginAsSeedUser(page);
  await page.goto('/invoices');
  await page.getByPlaceholder('חיפוש לפי ספק או מספר חשבונית').fill(invoiceNumber);
  const trigger = page
    .locator('tr.inv-row', { hasText: invoiceNumber })
    .getByRole('button', { name: 'צפה בקובץ' });
  // Named by its title: the vendor, then the invoice number and date.
  const sheet = page.getByRole('dialog', { name: new RegExp(`#${invoiceNumber}`) });
  const close = sheet.getByRole('button', { name: 'סגור', exact: true });

  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('app-document-viewer img')).toBeVisible();
  await expect(close).toBeFocused();
  await expectFocusTrapped(page, sheet);

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(close).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();

  // The backdrop: the page area beside the sheet, which sits at the inline-end (left) edge.
  await page.keyboard.press('Enter');
  await expect(sheet).toBeVisible();
  await expect.poll(async () => (await sheet.boundingBox())?.x, 'slid in to the left edge').toBe(0);
  await page.mouse.click((await sheet.boundingBox())!.width + 50, 50);
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
});

test.describe('delete account', () => {
  // The DELETE is answered with a 500 here, so the seed user is never deleted.
  test.use({
    allowedConsoleErrors: [/Failed to load resource: the server responded with a status of 500/],
  });

  test('focus stays inside, Esc closes and returns focus; while busy Esc is ignored and the error stays inside', async ({
    page,
  }) => {
    await loginAsSeedUser(page);
    await page.goto('/settings');
    const trigger = page.getByRole('button', { name: 'מחק חשבון' });
    const dialog = page.getByRole('dialog', { name: 'מחיקת חשבון' });
    const email = dialog.getByRole('textbox');

    await trigger.click();
    await expect(dialog).toBeVisible();
    await expect(email).toBeFocused();
    await expectFocusTrapped(page, dialog);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    const { release } = await holdRequests(page, 'DELETE', /^\/api\/account$/, (route) =>
      route.fulfill({ status: 500, json: { title: 'held by the test', status: 500 } }),
    );
    await trigger.click();
    await email.fill((await dialog.locator('.st-delete-email').textContent())!.trim());
    await dialog.getByRole('button', { name: 'מחק את החשבון לצמיתות' }).click();
    await expect(dialog.getByRole('button', { name: 'ביטול' })).toBeDisabled();
    await expectEscapeIgnored(page, dialog);

    release();
    await expect(dialog.locator('.wf-modal-banner')).toHaveText('מחיקת החשבון נכשלה. נסה שוב.');
    expect(await isOpen(dialog)).toBe(true);
    // The email field was disabled while busy, so focus fell to <body>; it comes back inside.
    await expect.poll(() => hasFocus(dialog)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});

test('upload reject: focus stays inside, Esc closes and returns focus, not while rejecting', async ({
  page,
  seedApi,
}) => {
  const { documentId } = await seedApi.uploadDocument(`E2E-KBD-UP-${Date.now()}`);

  await loginAsSeedUser(page);
  await page.goto('/upload');
  const row = page.locator('.up-status-row', { hasText: `מסמך #${documentId}` });
  const trigger = row.getByRole('button', { name: 'דחה' });
  const dialog = page.getByRole('dialog', { name: 'דחיית מסמך' });

  await trigger.click();
  await expect(dialog).toBeVisible();
  await expectFocusTrapped(page, dialog);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  const { release } = await holdRequests(page, 'POST', /^\/api\/documents\/\d+\/reject$/);
  await trigger.click();
  await dialog.getByRole('button', { name: 'דחה' }).click();
  await expect(dialog.getByRole('button', { name: 'ביטול' })).toBeDisabled();
  await expectEscapeIgnored(page, dialog);

  release();
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
});

test('invoice screen delete: focus stays inside, Esc closes and returns focus, not while deleting', async ({
  page,
  seedApi,
}) => {
  const { documentId } = await seedApi.uploadDocument(`E2E-KBD-RV-${Date.now()}`);

  await loginAsSeedUser(page);
  await page.goto(`/review/${documentId}`);
  await expect(page.locator('app-document-viewer img')).toBeVisible();
  // Desktop: the actions are at the top and the bottom; the top one opens it here.
  const trigger = page.locator('.ip-actions-top').getByRole('button', { name: 'מחק מסמך' });
  const dialog = page.getByRole('dialog', { name: 'מחק מסמך' });

  await trigger.click();
  await expect(dialog).toBeVisible();
  await expectFocusTrapped(page, dialog);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  const { release } = await holdRequests(page, 'POST', /^\/api\/documents\/\d+\/reject$/);
  await trigger.click();
  await dialog.getByRole('button', { name: 'מחק מסמך' }).click();
  await expect(dialog.getByRole('button', { name: 'ביטול' })).toBeDisabled();
  await expectEscapeIgnored(page, dialog);

  release();
  await expect(page).toHaveURL(/\/home$/);
});

test('saved invoice "⋯" menu: keyboard opens it, Esc closes it, and the confirmation returns focus', async ({
  page,
  seedApi,
}) => {
  const invoiceNumber = `E2E-KBD-MORE-${Date.now()}`;
  const invoiceId = await seedApi.createInvoice(invoiceNumber);

  await loginAsSeedUser(page);
  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.locator('#inv-number')).toHaveValue(invoiceNumber);
  const more = page.getByRole('button', { name: 'פעולות נוספות' });
  const item = page.getByRole('menuitem', { name: 'מחק מסמך' });

  await more.focus();
  await page.keyboard.press('ArrowDown');
  await expect(item).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(item).toBeHidden();
  await expect(more).toBeFocused();

  await page.keyboard.press('Enter');
  await item.click();
  const dialog = page.getByRole('dialog', { name: 'מחק מסמך' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();
});

test.describe('settings form modals', () => {
  // The POST is answered with a 500 here, so nothing is created.
  test.use({
    allowedConsoleErrors: [/Failed to load resource: the server responded with a status of 500/],
  });

  const cases = [
    {
      open: 'הוסף ספק',
      title: 'הוספת ספק חדש',
      save: 'שמור ספק',
      api: /^\/api\/suppliers$/,
      fill: async (dialog: Locator) => {
        await dialog.getByRole('textbox').first().fill('ספק בדיקת מקלדת');
        await dialog.getByPlaceholder('לדוגמה: 512345678').fill('512345678');
      },
      error: 'שמירת הספק נכשלה. בדוק את הנתונים ונסה שוב.',
    },
    {
      open: 'הוסף קטגוריה',
      title: 'הוספת קטגוריה חדשה',
      save: 'שמור קטגוריה',
      api: /^\/api\/categories$/,
      fill: async (dialog: Locator) => {
        await dialog.getByPlaceholder('לדוגמה: מזון, תחבורה').fill('קטגוריית בדיקת מקלדת');
      },
      error: 'שמירת הקטגוריה נכשלה. נסה שוב.',
    },
  ];

  for (const c of cases) {
    test(`${c.title}: focus stays inside, Esc closes and returns focus, not while saving`, async ({
      page,
    }) => {
      await loginAsSeedUser(page);
      await page.goto('/settings');
      // Settings is one screen: click once its last section has rendered (as settingsReady in
      // tests/visual/support/scenarios.ts does).
      await expect(page.getByRole('heading', { name: 'מחיקת חשבון' })).toBeVisible();
      const trigger = page.getByRole('button', { name: c.open });
      const dialog = page.getByRole('dialog', { name: c.title });

      await trigger.click();
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('textbox').first()).toBeFocused();
      await expectFocusTrapped(page, dialog);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      const { release } = await holdRequests(page, 'POST', c.api, (route) =>
        route.fulfill({ status: 500, json: { title: 'held by the test', status: 500 } }),
      );
      await trigger.click();
      await c.fill(dialog);
      await dialog.getByRole('button', { name: c.save }).click();
      await expect(dialog.getByRole('button', { name: 'ביטול' })).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'סגור', exact: true })).toBeDisabled();
      await expectEscapeIgnored(page, dialog);

      release();
      await expect(dialog.locator('.wf-modal-banner')).toHaveText(c.error);
      expect(await isOpen(dialog)).toBe(true);
      await expect.poll(() => hasFocus(dialog)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    });
  }
});
