import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { Device } from '../../../layout/shell/device';
import { ShellState } from '../../../layout/shell/shell-state';
import {
  InvoiceSearchResult,
  InvoiceSearchRow,
} from '../../../shared/data-access/invoices/invoice.model';
import { Invoices, SEARCH_DEBOUNCE_MS } from './invoices';

@Component({ template: '' })
class Blank {}

const PERIODS = [
  { start: '2026-12-01', end: '2026-12-31', state: 'open', invoiceCount: 3 },
  { start: '2026-11-01', end: '2026-11-30', state: 'ready', invoiceCount: 2 },
];
const SUPPLIERS = [
  { id: 20, name: 'ספק לדוגמה', taxId: null },
  { id: 21, name: 'דלק בדיקה', taxId: null },
];
const CATEGORIES = [
  { id: 1, name: 'דלק ותחבורה', isGlobal: false },
  { id: 2, name: 'ציוד משרדי', isGlobal: false },
];

let nextId = 100;
function row(overrides: Partial<InvoiceSearchRow> = {}): InvoiceSearchRow {
  const id = overrides.id ?? nextId++;
  return {
    id,
    invoiceNumber: `INV-${id}`,
    invoiceDate: '2026-12-06',
    status: 'Approved',
    itemsTotal: 381.36,
    total: 450,
    amount: 450,
    currency: 'ILS',
    supplierName: 'ספק לדוגמה',
    supplierId: 20,
    categoryId: 1,
    categoryName: 'דלק ותחבורה',
    dueDate: null,
    isPaid: false,
    hasFile: true,
    ...overrides,
  };
}

function result(
  items: InvoiceSearchRow[],
  overrides: Partial<InvoiceSearchResult> = {},
): InvoiceSearchResult {
  return {
    items,
    rowCount: items.length,
    nextOffset: null,
    summary: { count: items.length, total: 1234.56, preVat: 1046.24, vat: 188.32, notCounted: 0 },
    ...overrides,
  };
}

class FakeDevice {
  readonly phone = signal(false);
  readonly desktop = signal(true);
  readonly coarse = signal(false);
}

class FakeShell {
  readonly captureSheetOpen = signal(false);
  readonly documentsChanged$ = new Subject<unknown>();
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Invoices (the list)', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let device: FakeDevice;
  let shell: FakeShell;

  beforeEach(async () => {
    device = new FakeDevice();
    shell = new FakeShell();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'invoices', component: Invoices },
          { path: 'invoices/:id', component: Blank },
        ]),
        MessageService,
        { provide: Device, useValue: device },
        { provide: ShellState, useValue: shell },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  const el = () => harness.routeNativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  const stable = () => harness.fixture.whenStable();
  const settle = async () => {
    await wait(0);
    await stable();
  };
  const url = () => TestBed.inject(Router).url;

  /** The pending search request; `query` is its query string ('' for none). */
  function expectSearch(query: string): TestRequest {
    const req = http.expectOne((r) => r.url === '/api/invoices/search');
    expect(req.request.params.toString()).toBe(query);
    return req;
  }

  /** Opens a URL: the filter lists load first, then the search with `query`. */
  async function open(path: string, query = ''): Promise<TestRequest> {
    await harness.navigateByUrl(path);
    http.expectOne('/api/periods').flush(PERIODS);
    http.expectOne('/api/suppliers').flush(SUPPLIERS);
    http.expectOne('/api/categories').flush(CATEGORIES);
    await settle();
    return expectSearch(query);
  }

  async function show(req: TestRequest, body: InvoiceSearchResult): Promise<void> {
    req.flush(body);
    await settle();
  }

  const buttonByText = (label: string) =>
    [...el().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    );
  const buttonByName = (name: string) =>
    el().querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  const menuItem = (label: string) =>
    [...el().querySelectorAll<HTMLButtonElement>('[appMenuItem], .wf-menu-item')].find(
      (b) => b.textContent?.trim() === label,
    )!;
  const tableRows = () => [...el().querySelectorAll<HTMLTableRowElement>('tr.inv-row')];

  async function type(value: string): Promise<void> {
    const input = el().querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await stable();
  }

  describe('states', () => {
    it('shows the loading state, and no table, until the search answers', async () => {
      const req = await open('/invoices');
      expect(el().querySelector('app-page-state[data-state="loading"]')).not.toBeNull();
      expect(el().querySelector('table')).toBeNull();
      await show(req, result([row()]));
      expect(el().querySelector('app-page-state')).toBeNull();
      expect(el().querySelector('table')).not.toBeNull();
    });

    it('empty with no filters: a sentence and the capture action', async () => {
      await show(await open('/invoices'), result([]));
      expect(text()).toContain('עדיין אין כאן חשבוניות');
      expect(buttonByText('העלה חשבוניות')).toBeDefined();
      expect(el().querySelector('table')).toBeNull();
      expect(el().querySelector('.inv-summary')).toBeNull();
    });

    it('no results with a filter: a sentence and "ניקוי מסננים", which clears everything', async () => {
      const req = await open('/invoices?q=xyz&period=2026-12-01', 'q=xyz&period=2026-12-01');
      await show(req, result([]));
      expect(text()).toContain('אין חשבוניות שמתאימות לחיפוש ולמסננים.');
      const clear = el().querySelector<HTMLButtonElement>('.inv-state button')!;
      expect(clear.textContent?.trim()).toBe('ניקוי מסננים');
      clear.click();
      await settle();
      await show(expectSearch(''), result([row()]));
      expect(url()).toBe('/invoices');
      expect(el().querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('');
    });

    it('an error: the message and "נסה שוב", with no table under it', async () => {
      const req = await open('/invoices');
      req.flush(
        { title: 'x', status: 500, detail: 'אירעה שגיאה לא צפויה.' },
        { status: 500, statusText: 'Server Error' },
      );
      await settle();
      expect(text()).toContain('אירעה שגיאה לא צפויה.');
      expect(el().querySelector('table')).toBeNull();
      buttonByText('נסה שוב')!.click();
      await settle();
      await show(expectSearch(''), result([row()]));
      expect(tableRows().length).toBe(1);
    });

    it('a network error uses the shared message', async () => {
      const req = await open('/invoices');
      req.error(new ProgressEvent('error'), { status: 0 });
      await settle();
      expect(text()).toContain('לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שוב.');
    });

    it('a 400 on the dates is shown at the date range, and the filters stay', async () => {
      const req = await open(
        '/invoices?from=2026-12-10&to=2026-12-01',
        'from=2026-12-10&to=2026-12-01',
      );
      req.flush(
        {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { To: ['תאריך הסיום מוקדם מתאריך ההתחלה.'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
      await settle();
      expect(el().querySelector('#inv-filter-error')?.textContent).toContain(
        'תאריך הסיום מוקדם מתאריך ההתחלה.',
      );
      expect(el().querySelector('table')).toBeNull();
      expect(el().querySelector('app-page-state[data-state="error"]')).toBeNull();
      expect(text()).toContain('10/12/2026 – 01/12/2026');

      // In the range popover, the dates carry the message.
      buttonByText('טווח')!.click();
      await settle();
      const from = el().querySelector<HTMLInputElement>('#inv-range-panel input')!;
      expect(from.getAttribute('aria-invalid')).toBe('true');
      expect(from.getAttribute('aria-describedby')).toBe('inv-range-error');
      expect(el().querySelector('#inv-range-error')?.textContent).toContain('מוקדם');
    });
  });

  describe('summary', () => {
    it("shows the server's count, total, pre-VAT and VAT, and no waiting line at 0", async () => {
      await show(await open('/invoices'), result([row()]));
      const summary = el().querySelector('.inv-summary')!.textContent!;
      expect(summary).toContain('₪1,234.56');
      expect(summary).toContain('חשבונית אחת');
      expect(summary).toContain('לפני מע״מ');
      expect(summary).toContain('₪1,046.24');
      expect(summary).toContain('סכום המע״מ');
      expect(summary).toContain('₪188.32');
      expect(el().querySelector('.inv-summary-pending')).toBeNull();
    });

    it('adds the waiting line when notCounted > 0', async () => {
      const body = result([row(), row({ status: 'PendingReview' })]);
      body.summary = { count: 1, total: 450, preVat: 381.36, vat: 68.64, notCounted: 1 };
      await show(await open('/invoices'), body);
      expect(el().querySelector('.inv-summary-pending')?.textContent).toContain(
        'ועוד אחת שמחכה לבדיקה ועדיין לא בסכום',
      );
    });

    it('phone: the label names the count and the basis', async () => {
      device.phone.set(true);
      device.desktop.set(false);
      const body = result([row()]);
      body.summary.count = 18;
      await show(await open('/invoices'), body);
      expect(el().querySelector('.inv-summary-label')?.textContent).toContain(
        '18 חשבוניות · סה״כ כולל מע״מ',
      );
    });
  });

  describe('rows', () => {
    it('reads dd/MM/yyyy, ₪ with 2 decimals and "ללא קטגוריה"; a waiting row says "לבדיקה"', async () => {
      await show(
        await open('/invoices'),
        result([
          row({ id: 1, amount: 450, invoiceDate: '2026-12-06' }),
          row({ id: 2, status: 'PendingReview', categoryId: null, categoryName: null }),
        ]),
      );
      const [first, second] = tableRows();
      expect(first.textContent).toContain('06/12/2026');
      expect(first.querySelector('.inv-cell-amount')?.textContent?.trim()).toBe('₪450.00');
      expect(first.querySelector('app-status-pill')).toBeNull();
      expect(second.querySelector('.inv-cell-category')?.textContent?.trim()).toBe('ללא קטגוריה');
      expect(second.querySelector('app-status-pill')?.textContent?.trim()).toBe('לבדיקה');
      // No edit or delete in the row.
      expect(el().querySelector('[aria-label="מחיקה"], [aria-label="עריכה"]')).toBeNull();
    });

    it('a click anywhere on the row opens the invoice', async () => {
      await show(await open('/invoices'), result([row({ id: 7 })]));
      tableRows()[0].querySelector<HTMLElement>('.inv-cell-category')!.click();
      await settle();
      expect(url()).toBe('/invoices/7');
    });

    it('desktop: "פתח מקור" only with a file, and it opens the viewer; else "הוזנה ידנית"', async () => {
      await show(
        await open('/invoices'),
        result([row({ id: 1, hasFile: true }), row({ id: 2, hasFile: false })]),
      );
      const [withFile, manual] = tableRows();
      expect(el().querySelector('th.inv-col-source')?.textContent?.trim()).toBe('מקור');
      expect(manual.querySelector('.inv-cell-source')?.textContent?.trim()).toBe('הוזנה ידנית');
      expect(manual.querySelector('button')).toBeNull();

      withFile.querySelector<HTMLButtonElement>('button[aria-label="פתח מקור"]')!.click();
      await settle();
      expect(url()).toBe('/invoices');
      expect(
        el().ownerDocument.querySelector('.inv-file-drawer dialog')?.hasAttribute('open'),
      ).toBeTrue();
      http
        .expectOne('/api/documents/by-invoice/1/file')
        .flush(new Blob(['x'], { type: 'image/png' }));
      await settle();
    });

    it('tablet: the table has no "מקור" column', async () => {
      device.desktop.set(false);
      await show(await open('/invoices'), result([row()]));
      const heads = [...el().querySelectorAll('th')].map((th) => th.textContent?.trim());
      expect(heads).toEqual(['ספק', 'תאריך', 'מספר', 'קטגוריה', 'סה״כ']);
    });

    it('phone: two-line rows with no table; a manual invoice says it has no file', async () => {
      device.phone.set(true);
      device.desktop.set(false);
      await show(
        await open('/invoices'),
        result([row({ id: 3, hasFile: false, supplierName: 'דלק בדיקה' })]),
      );
      expect(el().querySelector('table')).toBeNull();
      const item = el().querySelector<HTMLAnchorElement>('a.inv-item')!;
      expect(item.getAttribute('href')).toBe('/invoices/3');
      expect(item.textContent).toContain('דלק בדיקה');
      expect(item.textContent).toContain('06/12/2026');
      expect(item.textContent).toContain('הוזנה ידנית, אין קובץ');
    });
  });

  describe('search', () => {
    it('typing fast sends one request, after the pause', async () => {
      await show(await open('/invoices'), result([row()]));
      await type('ד');
      await type('דל');
      await type('דלק');
      http.expectNone((r) => r.url === '/api/invoices/search');
      await wait(SEARCH_DEBOUNCE_MS + 50);
      await settle();
      await show(expectSearch('q=%D7%93%D7%9C%D7%A7'), result([row()]));
      expect(url()).toBe('/invoices?q=%D7%93%D7%9C%D7%A7');
    });

    it('a new search starts from the first page', async () => {
      const page1 = Array.from({ length: 20 }, () => row());
      await show(await open('/invoices'), result(page1, { rowCount: 45, nextOffset: 20 }));
      buttonByText('עוד 20')!.click();
      await settle();
      await show(
        expectSearch('offset=20'),
        result(
          Array.from({ length: 20 }, () => row()),
          { rowCount: 45, nextOffset: 40 },
        ),
      );
      expect(tableRows().length).toBe(40);

      await type('450');
      await wait(SEARCH_DEBOUNCE_MS + 50);
      await settle();
      await show(expectSearch('q=450'), result([row({ amount: 450 })]));
      expect(tableRows().length).toBe(1);
      expect(buttonByText('עוד 20')).toBeUndefined();
    });

    it('text typed before the filter lists load is kept and searched', async () => {
      await harness.navigateByUrl('/invoices');
      await type('DEMO-7');
      http.expectOne('/api/periods').flush(PERIODS);
      http.expectOne('/api/suppliers').flush(SUPPLIERS);
      http.expectOne('/api/categories').flush(CATEGORIES);
      await settle();
      await show(expectSearch(''), result([row()]));
      expect(el().querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('DEMO-7');
      await wait(SEARCH_DEBOUNCE_MS + 50);
      await settle();
      await show(expectSearch('q=DEMO-7'), result([row()]));
      expect(url()).toBe('/invoices?q=DEMO-7');
    });

    it('opens with the search text of the URL in the field', async () => {
      await show(await open('/invoices?q=abc', 'q=abc'), result([row()]));
      expect(el().querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('abc');
    });

    it('"ניקוי מסננים" right after typing wins over the pending search text', async () => {
      const req = await open('/invoices?period=2026-12-01', 'period=2026-12-01');
      await show(req, result([row()]));
      await type('abc');
      el().querySelector<HTMLButtonElement>('.inv-clear')!.click();
      await settle();
      await show(expectSearch(''), result([row()]));
      await wait(SEARCH_DEBOUNCE_MS + 50);
      await settle();
      http.expectNone((r) => r.url === '/api/invoices/search');
      expect(url()).toBe('/invoices');
      expect(el().querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('');
    });
  });

  describe('filters', () => {
    it("opens filtered from home's link, with a chip for each filter", async () => {
      const req = await open(
        '/invoices?supplierId=20&period=2026-12-01',
        'period=2026-12-01&supplierId=20',
      );
      await show(req, result([row()]));
      const chips = [...el().querySelectorAll('.inv-active-label')].map((c) =>
        c.textContent?.trim(),
      );
      expect(chips).toEqual(['דצמבר 2026', 'ספק לדוגמה']);
    });

    it("typing before the filter lists load keeps home's link's filters", async () => {
      await harness.navigateByUrl('/invoices?supplierId=20&period=2026-12-01');
      await type('DEMO');
      await wait(SEARCH_DEBOUNCE_MS + 50);
      await settle();
      const params = TestBed.inject(Router).parseUrl(url()).queryParams;
      expect(params).toEqual({ q: 'DEMO', period: '2026-12-01', supplierId: '20' });

      http.expectOne('/api/periods').flush(PERIODS);
      http.expectOne('/api/suppliers').flush(SUPPLIERS);
      http.expectOne('/api/categories').flush(CATEGORIES);
      await settle();
      await show(expectSearch('q=DEMO&period=2026-12-01&supplierId=20'), result([row()]));
      expect(el().querySelectorAll('.inv-active-chip').length).toBe(2);
      expect(el().querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('DEMO');
    });

    it('drops an unknown supplier, a period not in the list and a bad date, quietly', async () => {
      await harness.navigateByUrl(
        '/invoices?supplierId=99&period=2026-12-02&from=2026-13-01&to=2026-12-05&categoryId=2',
      );
      http.expectOne('/api/periods').flush(PERIODS);
      http.expectOne('/api/suppliers').flush(SUPPLIERS);
      http.expectOne('/api/categories').flush(CATEGORIES);
      await settle();
      await show(expectSearch('categoryId=2&to=2026-12-05'), result([row()]));
      expect(url()).toBe('/invoices?categoryId=2&to=2026-12-05');
      expect(el().querySelector('app-page-state[data-state="error"]')).toBeNull();
    });

    it('each filter narrows the list and shows its chip; ✕ removes it', async () => {
      await show(await open('/invoices'), result([row(), row()]));

      buttonByText('ספק')!.click();
      await stable();
      menuItem('דלק בדיקה').click();
      await settle();
      await show(expectSearch('supplierId=21'), result([row({ supplierId: 21 })]));
      expect(url()).toBe('/invoices?supplierId=21');
      expect(tableRows().length).toBe(1);

      buttonByText('תקופה')!.click();
      await stable();
      menuItem('נובמבר 2026').click();
      await settle();
      await show(expectSearch('period=2026-11-01&supplierId=21'), result([row()]));

      buttonByText('קטגוריה')!.click();
      await stable();
      menuItem('ציוד משרדי').click();
      await settle();
      await show(expectSearch('period=2026-11-01&supplierId=21&categoryId=2'), result([row()]));
      expect(
        [...el().querySelectorAll('.inv-active-label')].map((c) => c.textContent?.trim()),
      ).toEqual(['נובמבר 2026', 'דלק בדיקה', 'ציוד משרדי']);

      buttonByName('הסרת המסנן: דלק בדיקה')!.click();
      await settle();
      await show(expectSearch('period=2026-11-01&categoryId=2'), result([row()]));

      buttonByText('ניקוי מסננים')!.click();
      await settle();
      await show(expectSearch(''), result([row(), row()]));
      expect(el().querySelector('.inv-active')).toBeNull();
    });

    it('"ללא קטגוריה" sends noCategory', async () => {
      await show(await open('/invoices'), result([row()]));
      buttonByText('קטגוריה')!.click();
      await stable();
      menuItem('ללא קטגוריה').click();
      await settle();
      await show(
        expectSearch('noCategory=true'),
        result([row({ categoryId: null, categoryName: null })]),
      );
      expect(url()).toBe('/invoices?noCategory=true');
      expect(el().querySelector('.inv-active-label')?.textContent?.trim()).toBe('ללא קטגוריה');
    });

    it('the date range applies from the popover', async () => {
      await show(await open('/invoices'), result([row()]));
      buttonByText('טווח')!.click();
      await settle();
      const [from, to] = el().querySelectorAll<HTMLInputElement>('#inv-range-panel input');
      expect(el().ownerDocument.activeElement).toBe(from);
      from.value = '2026-12-01';
      from.dispatchEvent(new Event('change'));
      await settle();
      await show(expectSearch('from=2026-12-01'), result([row()]));
      to.value = '2026-12-15';
      to.dispatchEvent(new Event('change'));
      await settle();
      await show(expectSearch('from=2026-12-01&to=2026-12-15'), result([row()]));
      expect(el().querySelector('.inv-active-label')?.textContent?.trim()).toBe(
        '01/12/2026 – 15/12/2026',
      );
    });

    it('phone: "מסננים (2)" opens the sheet, whose selects apply at once', async () => {
      device.phone.set(true);
      device.desktop.set(false);
      const req = await open(
        '/invoices?period=2026-12-01&noCategory=true',
        'period=2026-12-01&noCategory=true',
      );
      await show(req, result([row()]));
      const button = el().querySelector<HTMLButtonElement>('.inv-filters-button')!;
      expect(button.textContent?.trim()).toBe('מסננים (2)');
      button.click();
      await settle();
      const sheet = el().querySelector('app-bottom-sheet dialog')!;
      expect(sheet.hasAttribute('open')).toBeTrue();
      const [period, supplier, category] = sheet.querySelectorAll('select');
      expect(period.value).toBe('2026-12-01');
      expect(category.value).toBe('none');
      supplier.value = '20';
      supplier.dispatchEvent(new Event('change'));
      await settle();
      await show(expectSearch('period=2026-12-01&supplierId=20&noCategory=true'), result([row()]));
      expect(button.textContent?.trim()).toBe('מסננים (3)');
    });
  });

  describe('"עוד 20"', () => {
    it('appends the next 20, is gone on the last page, and announces the count', async () => {
      const first = Array.from({ length: 20 }, () => row());
      await show(await open('/invoices'), result(first, { rowCount: 23, nextOffset: 20 }));
      expect(el().querySelector('.inv-shown')?.getAttribute('role')).toBe('status');
      expect(el().querySelector('.inv-shown')?.textContent?.trim()).toBe(
        'מוצגות 20 מתוך 23 חשבוניות',
      );

      const more = buttonByText('עוד 20')!;
      more.focus();
      more.click();
      await settle();
      const last = [row({ id: 901 }), row({ id: 902 }), row({ id: 903 })];
      await show(expectSearch('offset=20'), result(last, { rowCount: 23, nextOffset: null }));

      expect(tableRows().length).toBe(23);
      expect(buttonByText('עוד 20')).toBeUndefined();
      expect(el().querySelector('.inv-shown')?.textContent?.trim()).toBe(
        'מוצגות 23 מתוך 23 חשבוניות',
      );
      // The button is gone: focus moves to the first new row.
      await settle();
      const focused = el().ownerDocument.activeElement as HTMLElement;
      expect(focused.getAttribute('data-row')).toBe('20');
      expect(focused.getAttribute('href')).toBe('/invoices/901');
    });

    it('keeps focus on "עוד 20" while there is more', async () => {
      await show(
        await open('/invoices'),
        result(
          Array.from({ length: 20 }, () => row()),
          { rowCount: 60, nextOffset: 20 },
        ),
      );
      const more = buttonByText('עוד 20')!;
      more.focus();
      more.click();
      await settle();
      await show(
        expectSearch('offset=20'),
        result(
          Array.from({ length: 20 }, () => row()),
          { rowCount: 60, nextOffset: 40 },
        ),
      );
      expect(tableRows().length).toBe(40);
      expect(el().ownerDocument.activeElement).toBe(buttonByText('עוד 20')!);
    });

    it('does nothing while a new search is on its way', async () => {
      await show(
        await open('/invoices'),
        result(
          Array.from({ length: 20 }, () => row()),
          { rowCount: 33, nextOffset: 20 },
        ),
      );
      await type('450');
      await wait(SEARCH_DEBOUNCE_MS + 50);
      await settle();
      const pending = expectSearch('q=450');
      const more = buttonByText('עוד 20')!;
      expect(more.getAttribute('aria-disabled')).toBe('true');
      more.click();
      await settle();
      http.expectNone((r) => r.url === '/api/invoices/search');
      await show(pending, result([row({ amount: 450 })]));
      expect(tableRows().length).toBe(1);
    });
  });
});
