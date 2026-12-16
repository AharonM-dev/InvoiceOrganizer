import * as fs from 'node:fs';
import * as path from 'node:path';

export const FIXTURES_DIR = path.resolve(__dirname, '../fixtures');

/** Written by capture-fixtures.ts next to api.json. */
export interface FixtureMeta {
  /** Local date (YYYY-MM-DD) of the capture; the visual tests freeze the clock to it. */
  capturedAt: string;
  user: { id: string; email: string; username: string };
  /** Documents awaiting review: the Fake "clean" scenario and the one with warnings. */
  reviewDocuments: { clean: number; attention: number };
  /** A saved invoice that has its original file (opens in the invoices drawer). */
  invoiceWithFile: number;
}

export interface Fixtures {
  meta: FixtureMeta;
  /** Response bodies keyed by "GET /api/...?query", exactly as the app requests them. */
  api: Record<string, unknown>;
  file(name: 'document-clean.png' | 'document-attention.png' | 'document-invoice.png'): Buffer;
}

let cached: Fixtures | undefined;

export function loadFixtures(): Fixtures {
  cached ??= {
    meta: readJson('meta.json'),
    api: readJson('api.json'),
    file: (name) => fs.readFileSync(path.join(FIXTURES_DIR, name)),
  };
  return cached;
}

/** The fixed "now" of the visual tests: noon on the capture date, Israel time. */
export function fixedNow(meta: FixtureMeta): Date {
  return new Date(`${meta.capturedAt}T12:00:00+02:00`);
}

/**
 * Every GET the routed pages make in their default state, with "today" = meta.capturedAt.
 * Mirrors the request building in invoiceAnalytics.service.ts, document.service.ts and the pages;
 * the mock fails a test on any API request that is not in this list, so a drift shows up at once.
 */
export function appUrls(meta: FixtureMeta) {
  const [y, m, d] = meta.capturedAt.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = (date: Date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

  const monthStart = `${y}-${pad(m)}-01`;
  const monthEnd = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
  const trendFrom = ymd(new Date(y, m - 1 - 5, 1));
  const today = ymd(new Date(y, m - 1, d));

  return {
    // Shared
    profile: '/api/account/profile',
    categories: '/api/categories',
    suppliers: '/api/suppliers',
    hasInvoices: '/api/invoices/exists',
    // Home (the period): every period, newest first, and the current one's summary
    periods: '/api/periods',
    periodSummary: `/api/periods/${monthStart}/summary`,
    // The old dashboard (no longer routed; removed in R8.1): the current month and 6-month trend

    monthInvoices: `/api/invoices?fromDate=${monthStart}&toDate=${monthEnd}`,
    monthCategorySummary: `/api/invoices/summary/by-category?year=${y}&month=${m}`,
    trend: `/api/invoices/summary/by-month?from=${trendFrom}&to=${today}`,
    // All invoices (all-time Reports, which redirects to /home since R3; e2e cleanup)
    invoices: '/api/invoices',
    // The invoices list (R6.1): the search with no filter, with the periods, suppliers and
    // categories above for its filters. Added to api.json by hand from the captured list, with
    // each row's supplier and category; the next capture records it.
    search: '/api/invoices/search',
    categorySummary: '/api/invoices/summary/by-category',
    // Upload: the "awaiting review / failed" panel
    pendingDocuments: '/api/documents?status=PendingValidation,Failed',
    // The shell: the waiting count beside בית, read on every signed-in page
    waiting: '/api/documents/waiting',
    // The invoice screen: the saved invoice that has a file, the two drafts, and the
    // allocation-number schedule its live check uses
    invoiceDetail: `/api/invoices/${meta.invoiceWithFile}`,
    draftClean: `/api/ocr/draft/${meta.reviewDocuments.clean}`,
    draftAttention: `/api/ocr/draft/${meta.reviewDocuments.attention}`,
    allocationThresholds: '/api/rules/allocation-thresholds',
  };
}

export function appGetUrls(meta: FixtureMeta): string[] {
  return Object.values(appUrls(meta));
}

function readJson<T>(name: string): T {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8')) as T;
}
