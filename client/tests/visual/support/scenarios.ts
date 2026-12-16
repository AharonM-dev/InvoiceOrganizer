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

const { meta, api } = loadFixtures();
const url = appUrls(meta);

const serverError: MockResponse = {
  status: 500,
  body: {
    title: 'An unexpected error occurred.',
    status: 500,
    detail: 'אירעה שגיאה לא צפויה. נסה שוב מאוחר יותר.',
  },
};

// ---- Home (the period): the fixtures hold December, the open current period, and its summary.
// Other periods' summaries are written here, consistent with the fixtures' invoices by month.
type Json = Record<string, unknown>;
const periods = api[`GET ${url.periods}`] as Json[];
const currentSummary = api[`GET ${url.periodSummary}`] as Json;
const periodAt = (start: string): Json => {
  const found = periods.find((p) => p['start'] === start);
  if (!found) throw new Error(`No period ${start} in the fixtures`);
  return found;
};
/** A bar of a closed period's comparison: whole, so no same-day part (D-30 A2). */
const bar = (start: string, end: string, total: number, partial = false) => ({
  start,
  end,
  total,
  partial,
  sameDays: null,
});
const september = bar('2026-09-01', '2026-09-30', 3132.69);
const october = bar('2026-10-01', '2026-10-31', 798.12);

/** November: exported on 2 December, not yet marked sent, one document of it left out. */
const novemberSummary = {
  period: periodAt('2026-11-01'),
  total: 3380.3,
  preVat: 2864.66,
  vat: 515.64,
  pending: { count: 1, estimatedCount: 1, estimate: 1179.88 },
  comparison: {
    days: 30,
    partial: false,
    current: 3380.3,
    average: 1965.41,
    periodsUsed: 2,
    bars: [september, october, bar('2026-11-01', '2026-11-30', 3380.3)],
  },
  categories: [
    {
      kind: 'category',
      categoryId: 2,
      categoryName: 'ציוד משרדי',
      amount: 1690.15,
      invoiceCount: 1,
    },
    {
      kind: 'category',
      categoryId: 6,
      categoryName: 'שירותים מקצועיים',
      amount: 1100,
      invoiceCount: 1,
    },
    {
      kind: 'category',
      categoryId: 1,
      categoryName: 'מזון ושתייה',
      amount: 590.15,
      invoiceCount: 1,
    },
  ],
  suppliers: [
    { supplierId: 2, supplierName: 'משרדיה לדוגמה בע״מ', amount: 1690.15, invoiceCount: 1 },
    { supplierId: 1, supplierName: 'ספק לדוגמה בע״מ', amount: 1100, invoiceCount: 1 },
    { supplierId: 3, supplierName: 'דלק בדיקה בע״מ', amount: 590.15, invoiceCount: 1 },
  ],
};

/** October: sent on 4 November, then one invoice added, one fixed and one deleted. */
const octoberChanged = {
  ...periodAt('2026-10-01'),
  changed: true,
  vatDifference: 7.65,
  changes: [
    {
      kind: 'added',
      invoiceId: 14,
      totalBefore: null,
      totalAfter: 120,
      vatBefore: null,
      vatAfter: 18.31,
      vatDifference: 18.31,
    },
    {
      kind: 'fixed',
      invoiceId: 7,
      totalBefore: 300,
      totalAfter: 330,
      vatBefore: 45.76,
      vatAfter: 50.34,
      vatDifference: 4.58,
    },
    {
      kind: 'deleted',
      invoiceId: 11,
      totalBefore: 99.9,
      totalAfter: null,
      vatBefore: 15.24,
      vatAfter: null,
      vatDifference: -15.24,
    },
  ],
};
const octoberSummary = {
  period: octoberChanged,
  total: 848.22,
  preVat: 718.83,
  vat: 129.39,
  pending: { count: 0, estimatedCount: 0, estimate: 0 },
  comparison: {
    days: 31,
    partial: false,
    current: 848.22,
    average: 3132.69,
    periodsUsed: 1,
    bars: [september, bar('2026-10-01', '2026-10-31', 848.22)],
  },
  categories: [
    {
      kind: 'category',
      categoryId: 4,
      categoryName: 'תחזוקה ותיקונים',
      amount: 498.32,
      invoiceCount: 1,
    },
    {
      kind: 'category',
      categoryId: 3,
      categoryName: 'דלק ותחבורה',
      amount: 229.9,
      invoiceCount: 1,
    },
    { kind: 'uncategorized', categoryId: null, categoryName: null, amount: 120, invoiceCount: 1 },
  ],
  suppliers: [
    { supplierId: 1, supplierName: 'ספק לדוגמה בע״מ', amount: 498.32, invoiceCount: 1 },
    { supplierId: 3, supplierName: 'דלק בדיקה בע״מ', amount: 229.9, invoiceCount: 1 },
    { supplierId: 2, supplierName: 'משרדיה לדוגמה בע״מ', amount: 120, invoiceCount: 1 },
  ],
};

/** A new user: one open period with nothing in it, and nothing waiting. */
const emptyPeriod = {
  ...periodAt('2026-12-01'),
  invoiceCount: 0,
  pendingCount: 0,
};
const emptySummary = {
  period: emptyPeriod,
  total: 0,
  preVat: 0,
  vat: 0,
  pending: { count: 0, estimatedCount: 0, estimate: 0 },
  comparison: { days: 8, partial: true, current: 0, average: null, periodsUsed: 0, bars: [] },
  categories: [],
  suppliers: [],
};

/** Six waiting documents: every status, and one with no supplier name yet. */
const waitingSix = [
  {
    id: 21,
    status: 'to-review',
    supplierName: 'ספק לדוגמה בע״מ',
    estimatedTotal: 837.8,
    date: '2026-12-05',
    dateIsUploadDate: false,
    uploadedAt: '2026-12-08T09:20:00Z',
    fileType: 'png',
    checkCount: 0,
    checks: [],
    failureCode: null,
  },
  {
    id: 22,
    status: 'to-review',
    supplierName: 'חברת הדגמה לציוד משרדי בע״מ',
    estimatedTotal: 1179.88,
    date: '2026-11-28',
    dateIsUploadDate: false,
    uploadedAt: '2026-12-08T09:18:00Z',
    fileType: 'pdf',
    checkCount: 2,
    checks: [],
    failureCode: null,
  },
  {
    id: 23,
    status: 'reading',
    supplierName: null,
    estimatedTotal: null,
    date: '2026-12-08',
    dateIsUploadDate: true,
    uploadedAt: '2026-12-08T09:59:00Z',
    fileType: 'pdf',
    checkCount: 0,
    checks: [],
    failureCode: null,
  },
  {
    id: 24,
    status: 'failed',
    supplierName: null,
    estimatedTotal: null,
    date: '2026-12-07',
    dateIsUploadDate: true,
    uploadedAt: '2026-12-07T16:02:00Z',
    fileType: 'jpg',
    checkCount: 0,
    checks: [],
    failureCode: 'unreadable',
  },
  {
    id: 25,
    status: 'failed',
    supplierName: null,
    estimatedTotal: null,
    date: '2026-12-06',
    dateIsUploadDate: true,
    uploadedAt: '2026-12-06T11:40:00Z',
    fileType: 'tiff',
    checkCount: 0,
    checks: [],
    failureCode: 'unsupported-file',
  },
  {
    id: 26,
    status: 'to-review',
    supplierName: 'דלק בדיקה בע״מ',
    estimatedTotal: 243.13,
    date: '2026-12-03',
    dateIsUploadDate: false,
    uploadedAt: '2026-12-04T07:30:00Z',
    fileType: 'png',
    checkCount: 1,
    checks: [],
    failureCode: null,
  },
];

/** A 409 on a draft: the document is being read, its read failed, or it was saved or deleted. */
const draftConflict = (extra: Record<string, unknown>): MockResponse => ({
  status: 409,
  body: { title: 'Conflict', status: 409, ...extra },
});
const notFound: MockResponse = { status: 404, body: { title: 'Not Found', status: 404 } };
const savedInvoice = api[`GET ${url.invoiceDetail}`] as Json;

/** The longest names and amounts the phone layout has to hold. */
const longSupplier = 'חברת השירותים המאוחדת לניהול ואחזקת מבנים';
const longSummary = {
  ...currentSummary,
  total: 1234567.89,
  preVat: 1046244.0,
  vat: 188323.89,
  suppliers: [
    { supplierId: 1, supplierName: longSupplier, amount: 1234000, invoiceCount: 3 },
    { supplierId: 3, supplierName: 'דלק בדיקה בע״מ', amount: 567.89, invoiceCount: 1 },
  ],
};

// ---- The invoices list (R6.1): the search's captured answer, and states built from its rows.
type SearchRow = Json & { id: number; supplierId: number; invoiceDate: string; amount: number };
const searchAll = api[`GET ${url.search}`] as Json & { items: SearchRow[]; summary: Json };
const searchRows = searchAll.items;
const round2 = (n: number) => Math.round(n * 100) / 100;
/** A search answer for some rows: the summary is theirs (approved only, 18% VAT as in the fixtures). */
const searchResult = (rows: SearchRow[]) => {
  const counted = rows.filter((r) => r['status'] === 'Approved');
  const total = round2(counted.reduce((sum, r) => sum + r.amount, 0));
  const vat = round2(
    counted.reduce((sum, r) => sum + round2(r.amount - round2(r.amount / 1.18)), 0),
  );
  return {
    items: rows,
    rowCount: rows.length,
    nextOffset: null,
    summary: {
      count: counted.length,
      total,
      preVat: round2(total - vat),
      vat,
      notCounted: rows.length - counted.length,
    },
  };
};
const decemberOfSupplier1 = searchResult(
  searchRows.filter((r) => r.supplierId === 1 && r.invoiceDate >= '2026-12-01'),
);
/** 33 matches: the first 20 (the captured rows, then older copies of them with new ids and numbers). */
const morePage = {
  ...searchResult(
    Array.from({ length: 20 }, (_, i) =>
      i < searchRows.length
        ? searchRows[i]
        : {
            ...searchRows[i % searchRows.length],
            id: 200 + i,
            invoiceNumber: `DEMO-${100 + i}`,
            invoiceDate: `2026-08-${String(28 - i).padStart(2, '0')}`,
          },
    ),
  ),
  rowCount: 33,
  nextOffset: 20,
  summary: { ...searchAll.summary, count: 33 },
};
/** The newest row is still waiting for review. */
const waitingResult = searchResult([
  {
    ...searchRows[0],
    id: 14,
    invoiceNumber: 'VIS-0002',
    invoiceDate: '2026-12-07',
    status: 'PendingReview',
    amount: 590,
    total: 590,
    hasFile: true,
  },
  ...searchRows,
]);

/**
 * The draft with warnings, made to have four (spec §4.3): the lines against the pre-VAT amount and
 * the ח.פ. as read, plus totals that don't add up and a date after the capture date. Its supplier
 * is new, with the longest name.
 */
const fourWarnings = {
  ...(api[`GET ${url.draftAttention}`] as Json),
  supplierName: longSupplier,
  total: 1189.88,
  invoiceDate: '2026-12-20',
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

/** Home is ready once the period's total and the waiting list are in. */
const periodReady = async (page: Page) => {
  await expect(page.locator('.period-lead')).toBeVisible();
  await expect(page.locator('.waiting-list')).toBeVisible();
};
/** The invoices list is ready once the count under the rows is in (it follows the rows). */
const invoicesReady = (page: Page) => expect(page.locator('.inv-shown')).toBeVisible();
const originalReady = (page: Page) => expect(page.locator('app-document-viewer img')).toBeVisible();
/** The invoice screen: its fields and the original beside them. */
const invoiceReady = async (page: Page) => {
  await expect(page.locator('#inv-number')).not.toHaveValue('');
  await originalReady(page);
};
const savedReady = async (page: Page) => {
  await invoiceReady(page);
  await expect(page.getByText('תוקן ידנית').first()).toBeAttached();
};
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
function settingsData(
  profile: { reportingPeriod?: string; isDemo?: boolean } = {},
): Record<string, MockResponse> {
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

/**
 * Clicks an action of a row's "⋯" once its menu (or sheet) has finished opening. The menu slides
 * in (`wf-menu-in`); even at the reduced-motion duration it can still be on its first frame when
 * Playwright checks the item. Playwright then finds it "not stable", and its retry scrolls the item
 * to the bottom edge ({ block: 'end' }), which moves the page behind the next dialog (T-16).
 */
async function clickRowAction(page: Page, name: string): Promise<void> {
  const item = rowAction(page, name);
  await item.evaluate(async (el) => {
    const opening = (el.closest('.wf-menu-panel, dialog') ?? el).getAnimations({ subtree: true });
    await Promise.all(opening.map((animation) => animation.finished.catch(() => undefined)));
  });
  await item.click();
}

/** Waits until the animations under `selector` (a menu sliding in, the sheet moving) are done. */
async function animationsDone(page: Page, selector: string): Promise<void> {
  await page
    .locator(selector)
    .first()
    .evaluate(async (el) => {
      await Promise.all(
        el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined)),
      );
    });
}

/** The phone's sheet of fields, switched to full by its handle (R5.3). */
async function openSheetFull(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'הרחב שדות' }).click();
  await expect(page.getByRole('button', { name: 'צמצם שדות' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await animationsDone(page, 'app-fields-sheet .fs');
}

/** A PDF as the invoice's original: the mock serves PNGs, so this one route answers with a PDF. */
async function servePdfOriginal(page: Page): Promise<void> {
  await page.route(`**/api/documents/by-invoice/${meta.invoiceWithFile}/file`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/pdf',
      body: Buffer.from('%PDF-1.4\n%%EOF\n'),
    }),
  );
}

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

  // ---- Home: the period (R4.1–R4.3, D-23). "home" is the landing, so these are "period-*". ----
  { name: 'period', path: '/home', ready: periodReady },
  {
    name: 'period-empty',
    path: '/home',
    overrides: {
      [`GET ${url.periods}`]: { body: [emptyPeriod] },
      [`GET ${url.periodSummary}`]: { body: emptySummary },
      [`GET ${url.waiting}`]: { body: [] },
    },
    ready: async (page) => {
      await expect(page.locator('.period-empty')).toBeVisible();
      await expect(page.locator('.waiting-empty')).toBeVisible();
    },
  },
  {
    // Areas 2–4 share the summary: each says it failed, with its own retry; area 1 still loads.
    name: 'period-error',
    path: '/home',
    overrides: { [`GET ${url.periodSummary}`]: serverError },
    ready: async (page) => {
      await expect(page.locator('.waiting-list')).toBeVisible();
      // On a phone areas 3 and 4 are folded, so only area 2's retry shows.
      const retries = page.getByRole('button', { name: 'נסה שוב' });
      await expect(retries).toHaveCount(page.viewportSize()!.width < 768 ? 1 : 3);
    },
  },
  {
    // Six waiting rows: five, then "כל ה־6" opens the sixth in place.
    name: 'period-waiting-6',
    path: '/home',
    overrides: { [`GET ${url.waiting}`]: { body: waitingSix } },
    ready: async (page) => {
      await periodReady(page);
      await click('כל ה־6')(page);
      await expect(page.locator('.waiting-list > li')).toHaveCount(6);
    },
  },
  {
    // An older period, exported and waiting to be marked sent, with one document left out.
    name: 'period-older',
    path: '/home?period=2026-11-01',
    overrides: { 'GET /api/periods/2026-11-01/summary': { body: novemberSummary } },
    ready: async (page) => {
      await periodReady(page);
      await text('(כל התקופות)')(page);
    },
  },
  {
    // Sent, then changed: the warn tag, and "מה השתנה" open with the VAT difference.
    name: 'period-changed',
    path: '/home?period=2026-10-01',
    overrides: {
      [`GET ${url.periods}`]: {
        body: periods.map((p) => (p['start'] === '2026-10-01' ? octoberChanged : p)),
      },
      'GET /api/periods/2026-10-01/summary': { body: octoberSummary },
    },
    ready: async (page) => {
      await periodReady(page);
      await click('מה השתנה')(page);
      await expect(page.locator('#period-changes')).toBeVisible();
    },
  },
  {
    name: 'period-picker',
    path: '/home',
    ready: periodReady,
    open: async (page) => {
      await page.locator('.picker-trigger').click();
      // The menu from 768 up, the sheet on a phone: both are in the page, one is shown.
      await expect(page.locator('.picker-item:visible').first()).toBeVisible();
    },
  },
  {
    name: 'period-export-confirm',
    path: '/home',
    ready: periodReady,
    open: openDialog('ייצוא בכל זאת'),
    only: (combo) => combo.viewport !== 'tablet',
  },
  {
    name: 'period-mark-sent',
    path: '/home?period=2026-11-01',
    overrides: { 'GET /api/periods/2026-11-01/summary': { body: novemberSummary } },
    ready: periodReady,
    open: openDialog('סמן כנשלח'),
    only: (combo) => combo.viewport !== 'tablet',
  },
  {
    // On a phone areas 3 and 4 fold to one line each; here both are open.
    name: 'period-phone-open',
    path: '/home',
    ready: async (page) => {
      await periodReady(page);
      await click('בהשוואה לתקופות קודמות')(page);
      await click('לאן הלך הכסף')(page);
      await expect(page.locator('.money-lists')).toBeVisible();
    },
    only: phone,
  },
  {
    // A 40-character supplier and ₪1,234,567.89 on the narrowest layout.
    name: 'period-long',
    path: '/home',
    overrides: {
      [`GET ${url.periodSummary}`]: { body: longSummary },
      [`GET ${url.waiting}`]: {
        body: [{ ...waitingSix[1], supplierName: longSupplier, estimatedTotal: 123456.78 }],
      },
    },
    ready: async (page) => {
      await periodReady(page);
      await click('לאן הלך הכסף')(page);
      await expect(page.locator('.money-lists')).toBeVisible();
    },
    only: phone,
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
    ready: periodReady,
    open: async (page) => {
      await page.getByRole('button', { name: 'תפריט החשבון' }).click();
      await expect(page.getByRole('menuitem', { name: 'הגדרות' })).toBeFocused();
    },
    only: notPhone,
  },
  {
    name: 'shell-avatar-sheet',
    path: '/home',
    ready: periodReady,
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
    ready: periodReady,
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
    ready: periodReady,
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
    ready: periodReady,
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

  // ---- Invoices (R6.1): the list, with search, filters, one summary card and "עוד 20" ----
  { name: 'invoices', path: '/invoices', ready: invoicesReady },
  {
    // Nothing yet, and no filter: a sentence and the capture action.
    name: 'invoices-empty',
    path: '/invoices',
    overrides: { [`GET ${url.search}`]: { body: searchResult([]) } },
    ready: text('עדיין אין כאן חשבוניות'),
  },
  {
    // A search that finds nothing: a sentence and "ניקוי מסננים".
    name: 'invoices-no-results',
    path: '/invoices?q=xyz',
    overrides: { [`GET ${url.search}?q=xyz`]: { body: searchResult([]) } },
    ready: text('אין חשבוניות שמתאימות לחיפוש ולמסננים.'),
  },
  {
    name: 'invoices-error',
    path: '/invoices',
    overrides: { [`GET ${url.search}`]: serverError },
    ready: text('אירעה שגיאה לא צפויה'),
  },
  {
    // Home's supplier link: December and "ספק לדוגמה בע״מ", as active chips with ✕. On a
    // phone the filters button counts them, "מסננים (2)".
    name: 'invoices-filters',
    path: '/invoices?period=2026-12-01&supplierId=1',
    overrides: {
      [`GET ${url.search}?period=2026-12-01&supplierId=1`]: { body: decemberOfSupplier1 },
    },
    ready: async (page) => {
      await invoicesReady(page);
      await expect(page.locator('.inv-active-chip')).toHaveCount(2);
    },
  },
  {
    // Phone: the filters sheet, with the two filters chosen.
    name: 'invoices-filters-sheet',
    path: '/invoices?period=2026-12-01&supplierId=1',
    overrides: {
      [`GET ${url.search}?period=2026-12-01&supplierId=1`]: { body: decemberOfSupplier1 },
    },
    ready: invoicesReady,
    open: async (page) => {
      await click('מסננים (2)')(page);
      await expect(page.getByRole('dialog', { name: 'סינון החשבוניות' })).toBeVisible();
    },
    only: phone,
  },
  {
    // Tablet and desktop: a filter chip's menu, here the suppliers.
    name: 'invoices-supplier-menu',
    path: '/invoices',
    ready: invoicesReady,
    open: async (page) => {
      await click(/^ספק$/)(page);
      await expect(page.getByRole('menuitem', { name: 'כל הספקים' })).toBeFocused();
    },
    only: notPhone,
  },
  {
    // A 400 for a range that ends before it starts: the message at the dates.
    name: 'invoices-range-error',
    path: '/invoices?from=2026-12-10&to=2026-12-01',
    overrides: {
      [`GET ${url.search}?from=2026-12-10&to=2026-12-01`]: {
        status: 400,
        body: {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { To: ['תאריך הסיום מוקדם מתאריך ההתחלה.'] },
        },
      },
    },
    ready: text('תאריך הסיום מוקדם מתאריך ההתחלה.'),
  },
  {
    // More than 20: the first 20 and "עוד 20" under them.
    name: 'invoices-more',
    path: '/invoices',
    overrides: { [`GET ${url.search}`]: { body: morePage } },
    ready: async (page) => {
      await invoicesReady(page);
      await expect(page.getByRole('button', { name: 'עוד 20' })).toBeVisible();
    },
  },
  {
    // An invoice still waiting for review: listed with "לבדיקה", and the summary says it isn't
    // in the total.
    name: 'invoices-waiting',
    path: '/invoices',
    overrides: { [`GET ${url.search}`]: { body: waitingResult } },
    ready: async (page) => {
      await invoicesReady(page);
      await text('ועוד אחת שמחכה לבדיקה ועדיין לא בסכום')(page);
    },
  },
  {
    // Desktop's "מקור" column: "פתח מקור" opens the original file in a side sheet.
    name: 'invoices-file-drawer',
    path: '/invoices',
    ready: invoicesReady,
    open: async (page) => {
      await click('פתח מקור')(page);
      await expect(page.locator('.inv-file-drawer app-document-viewer img')).toBeVisible();
    },
    only: (combo) => combo.viewport === 'desktop',
  },

  // ---- The invoice screen (R5.1–R5.2): "לבדיקה" and "שמורה" ----
  // A clean draft. Others wait, so the action reads "אשר והמשך לבאה".
  { name: 'invoice-review', path: `/review/${meta.reviewDocuments.clean}`, ready: invoiceReady },
  {
    // Four warnings, all listed at the top, and a new supplier with the longest name the phone
    // has to hold (T-10).
    name: 'invoice-review-warnings',
    path: `/review/${meta.reviewDocuments.attention}`,
    overrides: { [`GET ${url.draftAttention}`]: { body: fourWarnings } },
    ready: async (page) => {
      await invoiceReady(page);
      await expect(page.getByText('4 דברים לבדוק')).toBeVisible();
    },
  },
  {
    // The same supplier and number as a saved invoice (D-30 A1): a warning that links to it.
    // Not on a desktop: the card arrives after the form is laid out, and there the form below it
    // settles at one of two subpixel offsets (7 pixels apart, CI and local alike). The desktop
    // warnings card is covered by invoice-review-warnings.
    name: 'invoice-review-duplicate',
    path: `/review/${meta.reviewDocuments.clean}`,
    only: (combo) => combo.viewport !== 'desktop',
    overrides: {
      'GET /api/invoices/duplicate?supplierId=1&invoiceNumber=DEMO-1001': {
        body: { invoiceId: 13 },
      },
    },
    ready: async (page) => {
      await invoiceReady(page);
      await expect(page.getByRole('link', { name: 'פתח' })).toBeVisible();
    },
  },
  {
    name: 'invoice-reading',
    path: `/review/${meta.reviewDocuments.clean}`,
    overrides: { [`GET ${url.draftClean}`]: draftConflict({ code: 'reading' }) },
    ready: async (page) => {
      await text('המערכת קוראת את החשבונית')(page);
      await originalReady(page);
    },
  },
  {
    name: 'invoice-failed',
    path: `/review/${meta.reviewDocuments.clean}`,
    overrides: {
      [`GET ${url.draftClean}`]: draftConflict({ code: 'failed', failureCode: 'unreadable' }),
    },
    ready: async (page) => {
      await expect(page.getByRole('button', { name: 'מלא ידנית' })).toBeVisible();
      await originalReady(page);
    },
  },
  {
    name: 'invoice-rejected',
    path: `/review/${meta.reviewDocuments.clean}`,
    overrides: { [`GET ${url.draftClean}`]: draftConflict({ code: 'rejected' }) },
    ready: text('המסמך נמחק, ולא נכלל בסכומים.'),
    only: notPhone,
  },
  {
    name: 'invoice-not-found',
    path: '/invoices/9999',
    overrides: { 'GET /api/invoices/9999': notFound },
    ready: text('החשבונית לא נמצאה.'),
    only: notPhone,
  },
  {
    name: 'invoice-delete-dialog',
    path: `/review/${meta.reviewDocuments.clean}`,
    ready: invoiceReady,
    open: openDialog('מחק מסמך'),
  },
  {
    // A saved upload with one field edited by hand (its number): "מהמסמך" and "תוקן ידנית".
    name: 'invoice-saved',
    path: `/invoices/${meta.invoiceWithFile}`,
    ready: savedReady,
  },
  {
    name: 'invoice-saved-no-file',
    path: `/invoices/${meta.invoiceWithFile}`,
    overrides: {
      [`GET ${url.invoiceDetail}`]: {
        body: { ...savedInvoice, hasFile: false, uploadedDocumentId: null, fieldSources: null },
      },
    },
    ready: async (page) => {
      await text('הוזנה ידנית, אין קובץ')(page);
      await expect(page.locator('#inv-number')).not.toHaveValue('');
    },
  },
  {
    // "⋯": a menu by the button; on a phone, a bottom sheet.
    name: 'invoice-saved-more',
    path: `/invoices/${meta.invoiceWithFile}`,
    ready: savedReady,
    open: async (page) => {
      await click('פעולות נוספות')(page);
      await expect(
        page
          .getByRole('menuitem', { name: 'מחק מסמך' })
          .or(page.getByRole('dialog', { name: 'פעולות נוספות' })),
      ).toBeVisible();
    },
  },
  {
    // The supplier list: a p-select with a filter, open.
    name: 'invoice-supplier-select',
    path: `/review/${meta.reviewDocuments.clean}`,
    ready: invoiceReady,
    open: async (page) => {
      await page.locator('#inv-supplier').click();
      await expect(page.locator('.p-select-overlay').getByRole('option').first()).toBeVisible();
    },
  },
  {
    name: 'invoice-new',
    path: '/invoices/new',
    ready: (page) => expect(page.locator('#inv-number')).toBeVisible(),
  },

  // ---- The phone: the fields in a sheet, the viewer's "⋯" and a PDF (R5.3–R5.4) ----
  // The half-open sheet is `invoice-review` and `invoice-review-warnings` at mobile.
  {
    name: 'invoice-review-sheet-full',
    path: `/review/${meta.reviewDocuments.attention}`,
    overrides: { [`GET ${url.draftAttention}`]: { body: fourWarnings } },
    ready: invoiceReady,
    open: openSheetFull,
    only: phone,
  },
  {
    // The viewer's "⋯" on a phone: rotate and download; zoom is by pinch.
    name: 'invoice-viewer-menu',
    path: `/invoices/${meta.invoiceWithFile}`,
    ready: savedReady,
    open: async (page) => {
      await page.getByRole('button', { name: 'פעולות על הקובץ' }).click();
      await expect(page.getByRole('menuitem', { name: 'סובב' })).toBeVisible();
      await animationsDone(page, 'app-document-viewer .wf-menu-panel');
    },
    only: phone,
  },
  {
    // A PDF on a phone: a card with "פתח את הקובץ" and "הורד" instead of the browser's viewer.
    name: 'invoice-viewer-pdf',
    path: `/invoices/${meta.invoiceWithFile}`,
    ready: (page) => expect(page.locator('#inv-number')).not.toHaveValue(''),
    open: async (page) => {
      await servePdfOriginal(page);
      await page.reload();
      await expect(page.getByRole('link', { name: 'פתח את הקובץ' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'הורד' })).toBeVisible();
    },
    only: phone,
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
    // A demo account (D-30, jj): a note instead of the email, "סיים את ההדגמה", the header mark.
    name: 'settings-demo',
    path: '/settings',
    overrides: settingsData({ isDemo: true }),
    ready: async (page) => {
      await settingsReady(page);
      await expect(page.getByText('חשבון הדגמה · נמחק אוטומטית תוך 24 שעות')).toBeVisible();
    },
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
      await clickRowAction(page, 'ערוך');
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
      await clickRowAction(page, 'מחק');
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
