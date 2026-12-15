import { Page, expect } from '@playwright/test';
import { appUrls, loadFixtures } from './fixtures';
import { MockResponse, sendOcrFinished } from './mock-api';

export type ViewportName = 'desktop' | 'tablet' | 'mobile';

export const VIEWPORTS: Record<ViewportName, { width: number; height: number }> = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
};

export interface Combo {
  /** File name of the screenshot, e.g. "desktop". */
  name: string;
  viewport: ViewportName;
}

/**
 * Desktop, tablet and mobile: the three layouts of the shell (spec §3; R3.0). The app is light only
 * (G3-05), so there is no theme axis.
 */
export const COMBOS: Combo[] = (['desktop', 'tablet', 'mobile'] as const).map((viewport) => ({
  name: viewport,
  viewport,
}));

/** The combinations a scenario is shot in. */
export function combosFor(scenario: Scenario): Combo[] {
  return COMBOS.filter((c) => !scenario.only || scenario.only(c));
}

export interface Scenario {
  name: string;
  path: string;
  /** Logged-in user in localStorage (default true). */
  auth?: boolean;
  overrides?: Record<string, MockResponse>;
  /** Waits for the page's own content after navigation (the spinner check is generic). */
  ready: (page: Page) => Promise<void>;
  /** Opens an overlay (dialog, picker, drawer). Overlay states are shot at the viewport size. */
  open?: (page: Page) => Promise<void>;
  /** Limit to some combinations, e.g. a state that only exists at narrow widths. */
  only?: (combo: Combo) => boolean;
  /** Skip with this reason, e.g. while the page is about to change and has no baseline yet. */
  skip?: string;
}

const { meta } = loadFixtures();
const url = appUrls(meta);

const serverError: MockResponse = {
  status: 500,
  body: {
    title: 'An unexpected error occurred.',
    status: 500,
    detail: 'אירעה שגיאה לא צפויה. נסה שוב מאוחר יותר.',
  },
};

const heading = (text: string) => (page: Page) =>
  expect(page.getByRole('heading', { name: text })).toBeVisible();
const text = (value: string | RegExp) => (page: Page) =>
  expect(page.getByText(value).first()).toBeVisible();

const dialog = (page: Page) => expect(page.getByRole('dialog')).toBeVisible();
const click = (name: string | RegExp) => async (page: Page) => {
  await page.getByRole('button', { name }).first().click();
};
const openDialog = (name: string | RegExp) => async (page: Page) => {
  await click(name)(page);
  await dialog(page);
};

const phone = (combo: Combo) => combo.viewport === 'mobile';
const notPhone = (combo: Combo) => combo.viewport !== 'mobile';

const dashboardReady = text('הוצאות החודש');
const invoicesReady = text(/מציג \d+ מתוך \d+ חשבוניות/);
const uploadReady = (page: Page) => expect(page.locator('#up-pending-title')).toBeVisible();
const reviewReady = (page: Page) => expect(page.locator('app-document-viewer img')).toBeVisible();
// Settings is one screen: wait for its last section and for both lists (or their error states).
const settingsReady = async (page: Page) => {
  await heading('מחיקת חשבון')(page);
  await expect(page.locator('#st-suppliers app-page-state[data-state="loading"]')).toHaveCount(0);
  await expect(page.locator('#st-categories app-page-state[data-state="loading"]')).toHaveCount(0);
  // The profile has loaded: the period options are enabled (the axe suite mocks without overrides,
  // so the stored length may be missing there).
  await expect(page.locator('input[name="st-period"]').first()).toBeEnabled();
};

/**
 * Settings data the captured fixtures don't have: the profile's reporting period, two suppliers
 * with a default category and one global category (it has the "ברירת מחדל" tag and no actions).
 */
function settingsData(profile: { reportingPeriod?: string } = {}): Record<string, MockResponse> {
  const fixtures = loadFixtures().api as Record<string, unknown>;
  const suppliers = fixtures[`GET ${url.suppliers}`] as { id: number }[];
  const categories = fixtures[`GET ${url.categories}`] as unknown[];
  const defaults: Record<number, number> = { 3: 3, 2: 2 };
  return {
    [`GET ${url.profile}`]: {
      body: {
        ...(fixtures[`GET ${url.profile}`] as object),
        reportingPeriod: 'Month',
        ...profile,
      },
    },
    [`GET ${url.suppliers}`]: {
      body: suppliers.map((s) => ({ ...s, defaultCategoryId: defaults[s.id] ?? null })),
    },
    [`GET ${url.categories}`]: {
      body: [...categories, { id: 100, name: 'כללי', isGlobal: true }],
    },
  };
}

/** An action of a row's "⋯": an item of its menu, or a row of its sheet on a phone. */
const rowAction = (page: Page, name: string) =>
  page
    .locator('.wf-menu-panel:not([hidden]) .wf-menu-item, dialog[open] .wf-sheet-action')
    .filter({ hasText: name });

export const SCENARIOS: Scenario[] = [
  // ---- Public pages ----
  {
    name: 'home',
    path: '/',
    auth: false,
    // Reduced motion: the document is one still picture with all four tags on it. Checked on the
    // computed style, since the screenshot itself jumps any animation to its end.
    ready: async (page) => {
      const tags = page.locator('app-home .doc-tag');
      await expect(tags).toHaveCount(4);
      for (const tag of await tags.all()) {
        await expect(tag).toHaveCSS('animation-name', 'none');
        await expect(tag).toHaveCSS('opacity', '1');
      }
      await expect(page.locator('app-home .doc-scan')).toBeHidden();
    },
  },
  {
    name: 'home-demo-limit',
    path: '/',
    auth: false,
    overrides: {
      'POST /api/account/demo': {
        status: 429,
        body: { title: 'Too Many Requests', status: 429, detail: 'Demo limit reached' },
      },
    },
    ready: async (page) => {
      await page.getByTestId('landing-demo').click();
      await text(/נכנסו להדגמה יותר מדי פעמים/)(page);
    },
  },
  {
    name: 'login',
    path: '/login',
    auth: false,
    ready: (page) => expect(page.getByTestId('login-submit')).toBeVisible(),
  },
  {
    name: 'login-error',
    path: '/login',
    auth: false,

    overrides: { 'POST /api/account/login': { status: 401, body: 'Invalid credentials' } },
    ready: async (page) => {
      await page.getByTestId('login-email').fill(meta.user.email);
      await page.getByTestId('login-password').fill('wrong-password');
      await page.getByTestId('login-submit').click();
      await text('אימייל או סיסמה שגויים')(page);
    },
  },
  {
    name: 'register',
    path: '/register',
    auth: false,
    ready: (page) => expect(page.locator('app-register form')).toBeVisible(),
  },
  {
    name: 'register-username-blank',
    path: '/register',
    auth: false,
    ready: async (page) => {
      await page.locator('#reg-username').fill('   ');
      await page.locator('#reg-email').fill(meta.user.email);
      await page.locator('#reg-password').fill('password1');
      await page.getByRole('button', { name: 'ליצירת חשבון חינם' }).click();
      await expect(page.locator('#reg-username-error')).toBeVisible();
    },
  },

  // ---- Home: today's dashboard at /home until R4.1 (D-23) ----
  { name: 'dashboard', path: '/home', ready: dashboardReady },
  {
    name: 'dashboard-empty',
    path: '/home',
    overrides: {
      [`GET ${url.hasInvoices}`]: { body: false },
      [`GET ${url.monthInvoices}`]: { body: [] },
      [`GET ${url.monthCategorySummary}`]: { body: [] },
      [`GET ${url.trend}`]: { body: [] },
    },
    ready: text('העלאת חשבונית'),
  },
  {
    name: 'dashboard-error',
    path: '/home',
    overrides: { [`GET ${url.monthInvoices}`]: serverError },
    ready: text('נסה שוב'),
  },

  // ---- The shell (R3): top bar, tabs, avatar, capture, toast ----
  {
    // The waiting count is text beside בית (Q-05). Every page shows the fixtures' 2; this is 12,
    // on a page where בית is not the current tab.
    name: 'shell-waiting-12',
    path: '/invoices',
    overrides: {
      [`GET ${url.waiting}`]: {
        body: Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, status: 'to-review' })),
      },
    },
    ready: async (page) => {
      await invoicesReady(page);
      await text('12 מחכות')(page);
    },
  },
  {
    name: 'shell-avatar-menu',
    path: '/home',
    ready: dashboardReady,
    open: async (page) => {
      await page.getByRole('button', { name: 'תפריט החשבון' }).click();
      await expect(page.getByRole('menuitem', { name: 'הגדרות' })).toBeFocused();
    },
    only: notPhone,
  },
  {
    name: 'shell-avatar-sheet',
    path: '/home',
    ready: dashboardReady,
    open: async (page) => {
      await page.getByRole('button', { name: 'תפריט החשבון' }).click();
      await expect(page.getByRole('dialog', { name: 'תפריט החשבון' })).toBeVisible();
    },
    only: phone,
  },
  {
    // Desktop: the arrow beside "העלה חשבוניות"; tablet: the button itself opens the menu.
    name: 'shell-capture-menu',
    path: '/home',
    ready: dashboardReady,
    open: async (page) => {
      const arrow = page.getByRole('button', { name: 'עוד דרכים להוסיף חשבונית' });
      if (await arrow.isVisible()) await arrow.click();
      else await page.getByRole('button', { name: 'העלה חשבוניות' }).click();
      await expect(page.getByRole('menuitem', { name: 'בחר קבצים' })).toBeFocused();
    },
    only: notPhone,
  },
  {
    name: 'shell-capture-sheet',
    path: '/home',
    ready: dashboardReady,
    open: async (page) => {
      await page.getByRole('button', { name: 'הוסף חשבונית' }).click();
      await expect(page.getByRole('dialog', { name: 'הוספת חשבונית' })).toBeVisible();
    },
    only: phone,
  },
  {
    // A picked file uploads at once; once the hub says it's read, its toast carries one action.
    // The pointer rests on the toast, which holds it open for the shot.
    name: 'shell-upload-toast',
    path: '/home',
    overrides: { 'POST /api/upload': { body: { uploadedDocumentId: meta.reviewDocuments.clean } } },
    ready: dashboardReady,
    open: async (page) => {
      const uploaded = page.waitForResponse((res) => res.url().endsWith('/api/upload'));
      await page.locator('app-capture-button input[type=file][multiple]').setInputFiles({
        name: 'invoice-example.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4'),
      });
      await uploaded;
      sendOcrFinished(page, meta.reviewDocuments.clean);
      const toast = page.locator('.wf-toast');
      await expect(toast.getByRole('button', { name: 'פתח' })).toBeVisible();
      await toast.locator('.wf-toast-message').hover();
    },
  },

  // ---- Upload ----
  { name: 'upload', path: '/upload', ready: uploadReady },
  {
    name: 'upload-empty',
    path: '/upload',
    overrides: { [`GET ${url.pendingDocuments}`]: { body: [] } },
    ready: uploadReady,
  },
  {
    name: 'upload-error',
    path: '/upload',
    overrides: { [`GET ${url.pendingDocuments}`]: serverError },
    ready: text('אירעה שגיאה לא צפויה'),
  },
  {
    name: 'upload-reject-dialog',
    path: '/upload',
    ready: uploadReady,
    open: openDialog('דחה'),
  },

  // ---- Review ----
  { name: 'review', path: `/review/${meta.reviewDocuments.clean}`, ready: reviewReady },
  {
    name: 'review-warnings',
    path: `/review/${meta.reviewDocuments.attention}`,
    ready: reviewReady,
  },
  {
    name: 'review-error',
    path: `/review/${meta.reviewDocuments.clean}`,
    overrides: {
      [`GET ${url.draftClean}`]: {
        status: 409,
        body: {
          title: 'Conflict',
          status: 409,
          detail: 'החשבונית כבר נשמרה. לא ניתן לשמור את אותו מסמך פעמיים.',
        },
      },
    },
    ready: text('החשבונית כבר נשמרה'),
  },
  {
    name: 'review-supplier-select',
    path: `/review/${meta.reviewDocuments.attention}`,
    ready: reviewReady,
    open: async (page) => {
      await page.locator('.rv-pick p-select').click();
      // Scoped to the overlay: the native selects of the document details have options too.
      await expect(page.locator('.p-select-overlay').getByRole('option').first()).toBeVisible();
    },
  },
  {
    name: 'review-supplier-dialog',
    path: `/review/${meta.reviewDocuments.clean}`,
    ready: reviewReady,
    open: openDialog('ספק חדש'),
  },
  {
    name: 'review-category-dialog',
    path: `/review/${meta.reviewDocuments.clean}`,
    ready: reviewReady,
    open: openDialog('קטגוריה חדשה'),
  },
  {
    name: 'review-reject-dialog',
    path: `/review/${meta.reviewDocuments.clean}`,
    ready: reviewReady,
    open: openDialog('דחה'),
  },

  // ---- Invoices ----
  { name: 'invoices', path: '/invoices', ready: invoicesReady },
  {
    name: 'invoices-empty',
    path: '/invoices',
    overrides: { [`GET ${url.invoices}`]: { body: [] } },
    ready: text('אין חשבוניות תואמות לחיפוש.'),
  },
  {
    name: 'invoices-error',
    path: '/invoices',
    overrides: { [`GET ${url.invoices}`]: serverError },
    ready: text('טעינת החשבוניות נכשלה.'),
  },
  {
    name: 'invoices-delete-dialog',
    path: '/invoices',
    ready: invoicesReady,
    open: openDialog('מחיקה'),
  },
  {
    name: 'invoices-file-drawer',
    path: '/invoices',
    ready: invoicesReady,
    open: async (page) => {
      await click('צפה בקובץ')(page);
      await expect(page.locator('.inv-file-drawer app-document-viewer img')).toBeVisible();
    },
  },

  // ---- Invoice form: manual entry and edit ----
  {
    name: 'invoice-new',
    path: '/invoices/new',
    ready: (page) => expect(page.locator('#if-number')).toBeVisible(),
  },
  {
    name: 'invoice-edit',
    path: `/invoices/${meta.invoiceWithFile}`,
    ready: async (page) => {
      await expect(page.locator('app-document-viewer img')).toBeVisible();
      await expect(page.locator('#if-number')).not.toHaveValue('');
    },
  },

  // ---- Settings ----
  // One screen with five sections (R7.1). The captured fixtures predate the reporting period and
  // the default categories, so the settings scenarios add them (settingsData).
  { name: 'settings', path: '/settings', overrides: settingsData(), ready: settingsReady },
  {
    // The other length stored: the second option is the selected one.
    name: 'settings-period-two-months',
    path: '/settings',
    overrides: settingsData({ reportingPeriod: 'TwoMonths' }),
    ready: settingsReady,
  },
  {
    name: 'settings-categories-error',
    path: '/settings',
    overrides: { ...settingsData(), [`GET ${url.categories}`]: serverError },
    ready: async (page) => {
      await settingsReady(page);
      await text('טעינת הקטגוריות נכשלה')(page);
    },
  },
  {
    name: 'settings-suppliers-error',
    path: '/settings',
    overrides: { ...settingsData(), [`GET ${url.suppliers}`]: serverError },
    ready: async (page) => {
      await settingsReady(page);
      await text('טעינת רשימת הספקים נכשלה')(page);
    },
  },
  {
    // The "⋯" of a supplier row: a menu by the button; a bottom sheet on a phone.
    name: 'settings-row-actions',
    path: '/settings',
    overrides: settingsData(),
    ready: settingsReady,
    open: async (page) => {
      await page
        .getByRole('button', { name: /^פעולות עבור / })
        .first()
        .click();
      await expect(rowAction(page, 'ערוך')).toBeVisible();
      await page.mouse.move(0, 0); // no hover look on the row under the pointer
    },
  },
  {
    name: 'settings-category-dialog',
    path: '/settings',
    overrides: settingsData(),
    ready: settingsReady,
    open: openDialog('הוסף קטגוריה'),
  },
  {
    name: 'settings-supplier-dialog',
    path: '/settings',
    overrides: settingsData(),
    ready: settingsReady,
    open: openDialog('הוסף ספק'),
  },
  {
    // An edit: a centred dialog, a bottom sheet on a phone.
    name: 'settings-supplier-edit-dialog',
    path: '/settings',
    overrides: settingsData(),
    ready: settingsReady,
    open: async (page) => {
      await page
        .getByRole('button', { name: /^פעולות עבור / })
        .first()
        .click();
      await rowAction(page, 'ערוך').click();
      await expect(page.getByRole('dialog', { name: 'עריכת ספק' })).toBeVisible();
      await page.mouse.move(0, 0); // no hover look on the control under the pointer
    },
  },
  {
    // Deleting a category that a supplier has as its default: the confirmation says so.
    name: 'settings-category-delete-confirm',
    path: '/settings',
    overrides: settingsData(),
    ready: settingsReady,
    open: async (page) => {
      await page.getByRole('button', { name: 'פעולות עבור דלק ותחבורה' }).click();
      await rowAction(page, 'מחק').click();
      await expect(page.getByRole('dialog', { name: 'מחיקת קטגוריה' })).toBeVisible();
      await page.mouse.move(0, 0); // the sheet's "מחק" row was under the pointer, now its button is
    },
  },
  {
    name: 'settings-delete-account-dialog',
    path: '/settings',
    overrides: settingsData(),
    ready: settingsReady,
    open: openDialog('מחק חשבון'),
  },
];
