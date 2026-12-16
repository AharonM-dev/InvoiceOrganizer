import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { RouterTestingHarness } from '@angular/router/testing';
import { ShellState, WaitingLoad } from '../../../layout/shell/shell-state';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { PeriodFile } from '../data-access/period-export';
import type { PeriodDto, PeriodSummaryDto, WaitingItem } from '../data-access/period.models';
import { period, waitingItem } from '../data-access/period.testing';
import { PeriodPage } from './period-page';

@Component({ template: '' })
class Blank {}

const DEC = period({ start: '2026-12-01', end: '2026-12-31', invoiceCount: 4 });
const NOV = period({
  start: '2026-11-01',
  end: '2026-11-30',
  state: 'awaiting-send',
  exportedAt: '2026-11-12T10:00:00Z',
});

function summary(p: PeriodDto, overrides: Partial<PeriodSummaryDto> = {}): PeriodSummaryDto {
  return {
    period: p,
    total: 2183.75,
    preVat: 1850.65,
    vat: 333.1,
    pending: { count: 0, estimatedCount: 0, estimate: 0 },
    comparison: {
      days: 8,
      partial: true,
      current: 2183.75,
      average: 1950,
      periodsUsed: 1,
      bars: [
        { start: '2026-11-01', end: '2026-11-30', total: 3000, partial: false, sameDays: 1950 },
        { start: p.start, end: p.end, total: 2183.75, partial: true, sameDays: null },
      ],
    },
    categories: [
      { kind: 'category', categoryId: 1, categoryName: 'דלק', amount: 1800, invoiceCount: 2 },
      { kind: 'other', categoryId: null, categoryName: null, amount: 200, invoiceCount: 1 },
      {
        kind: 'uncategorized',
        categoryId: null,
        categoryName: null,
        amount: 183.75,
        invoiceCount: 1,
      },
    ],
    suppliers: [{ supplierId: 20, supplierName: 'ספק לדוגמה', amount: 2183.75, invoiceCount: 4 }],
    ...overrides,
  };
}

class FakeShell {
  readonly waitingItems = signal<readonly WaitingItem[]>([]);
  readonly waitingLoad = signal<WaitingLoad>('ready');
  readonly captureSheetOpen = signal(false);
  readonly refresh = jasmine.createSpy('refresh');
  readonly documentsChanged$ = new Subject<unknown>();
}

describe('PeriodPage (home)', () => {
  let http: HttpTestingController;
  let shell: FakeShell;
  let harness: RouterTestingHarness;
  let file: jasmine.SpyObj<PeriodFile>;

  beforeEach(async () => {
    shell = new FakeShell();
    file = jasmine.createSpyObj<PeriodFile>('PeriodFile', ['download']);
    file.download.and.resolveTo();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'home', component: PeriodPage },
          { path: 'review/:id', component: Blank },
          { path: 'invoices', component: Blank },
          { path: 'invoices/:id', component: Blank },
        ]),
        { provide: ShellState, useValue: shell },
        { provide: PeriodFile, useValue: file },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  const el = () => harness.routeNativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  const stable = () => harness.fixture.whenStable();
  /** Lets an action's promise chain (request, download, new state) run to its end. */
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await stable();
  };

  async function open(url: string, s: Partial<PeriodSummaryDto> = {}, list = [DEC, NOV]) {
    await harness.navigateByUrl(url);
    http.expectOne('/api/periods').flush(list);
    await stable();
    const shown = list.find((p) => url.includes(p.start)) ?? list[0];
    http.expectOne(`/api/periods/${shown.start}/summary`).flush(summary(shown, s));
    await stable();
  }

  const button = (label: string) =>
    [...el().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes(label),
    )!;
  const dialogButton = (label: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find((b) =>
      b.textContent?.includes(label),
    )!;

  describe('the period on screen', () => {
    it('is the current one by default, with the total, the split and the state line', async () => {
      await open('/home');
      expect(el().querySelector('h1')?.textContent).toContain('דצמבר 2026');
      expect(text()).toContain('₪2,183');
      expect(text()).toContain('לפני מע״מ');
      expect(text()).toContain('₪1,850.65');
      expect(text()).not.toContain('מציג את');
      expect(text()).not.toContain('(כל התקופות)');
    });

    it('an older one from ?period=: the bar back and "(כל התקופות)"', async () => {
      await open('/home?period=2026-11-01');
      expect(el().querySelector('h1')?.textContent).toContain('נובמבר 2026');
      expect(text()).toContain('מציג את נובמבר 2026');
      expect(text()).toContain('(כל התקופות)');

      button('חזרה לתקופה הנוכחית').click();
      await stable();
      expect(TestBed.inject(Router).url).toBe('/home');
      http.expectOne('/api/periods/2026-12-01/summary').flush(summary(DEC));
    });

    for (const value of ['2025-01-01', 'not-a-date', '2026-11-31']) {
      it(`an unknown or malformed ?period=${value} shows the current period`, async () => {
        await open(`/home?period=${value}`);
        expect(el().querySelector('h1')?.textContent).toContain('דצמבר 2026');
        expect(text()).not.toContain('מציג את');
      });
    }

    it('a two-month user: "נוב–דצמ 2026"', async () => {
      const two = period({ start: '2026-11-01', end: '2026-12-31' });
      await open('/home', {}, [two]);
      expect(el().querySelector('h1')?.textContent).toContain('נוב–דצמ 2026');
    });
  });

  describe('area 1, מחכה לך', () => {
    const rows = () => el().querySelectorAll('.waiting-list > li');

    it('empty: "הכול מעודכן" with the illustration', async () => {
      await open('/home');
      expect(text()).toContain('הכול מעודכן');
      expect(el().querySelector('app-empty-illustration')).not.toBeNull();
    });

    it('one row, and five with no "כל ה־N"', async () => {
      shell.waitingItems.set([waitingItem()]);
      await open('/home');
      expect(rows().length).toBe(1);
      shell.waitingItems.set(Array.from({ length: 5 }, (_, i) => waitingItem({ id: i + 1 })));
      await stable();
      expect(rows().length).toBe(5);
      expect(text()).not.toContain('כל ה־');
    });

    it('six: five shown, then "כל ה־6" opens the sixth in place', async () => {
      shell.waitingItems.set(Array.from({ length: 6 }, (_, i) => waitingItem({ id: i + 1 })));
      await open('/home');
      expect(rows().length).toBe(5);
      const more = button('כל ה־6');
      expect(more.getAttribute('aria-expanded')).toBe('false');
      more.click();
      await stable();
      expect(rows().length).toBe(6);
      expect(more.getAttribute('aria-expanded')).toBe('true');
    });

    it('statuses and reasons; a row being read is not a link', async () => {
      shell.waitingItems.set([
        waitingItem({ id: 1, checkCount: 0 }),
        waitingItem({ id: 2, checkCount: 2 }),
        waitingItem({
          id: 3,
          status: 'reading',
          supplierName: null,
          estimatedTotal: null,
          fileType: 'pdf',
        }),
        waitingItem({
          id: 4,
          status: 'failed',
          estimatedTotal: null,
          failureCode: 'unsupported-file',
        }),
        waitingItem({
          id: 5,
          status: 'failed',
          estimatedTotal: null,
          failureCode: 'service-unavailable',
        }),
        waitingItem({ id: 6, status: 'failed', estimatedTotal: null, failureCode: 'unreadable' }),
      ]);
      await open('/home');
      button('כל ה־6').click();
      await stable();
      const items = [...rows()];
      expect(items[0].textContent).toContain('הכול תואם');
      expect(items[1].textContent).toContain('2 דברים לבדוק');
      expect(items[2].textContent).toContain('בקריאה');
      expect(items[2].textContent).toContain('מסמך PDF');
      expect(items[2].querySelector('a')).toBeNull();
      expect(items[2].textContent).not.toContain('₪');
      expect(items[3].textContent).toContain('לא הצלחנו לקרוא');
      expect(items[3].textContent).toContain('סוג הקובץ לא נתמך');
      expect(items[4].textContent).toContain('שירות הקריאה לא היה זמין');
      expect(items[5].textContent).toContain('המסמך לא קריא');
      expect(items[0].querySelector('a')?.getAttribute('href')).toBe('/review/1');
      expect(items[3].querySelector('a')?.getAttribute('href')).toBe('/review/4');
      // The status reads as a word, the icon is hidden.
      const pill = items[1].querySelector('app-status-pill')!;
      expect(pill.querySelector('i')?.getAttribute('aria-hidden')).toBe('true');
      expect(pill.textContent?.trim()).toBe('2 דברים לבדוק');
    });

    it('an error shows its message and "נסה שוב"; the other areas still show', async () => {
      shell.waitingLoad.set('error');
      await open('/home');
      expect(text()).toContain('לא הצלחנו לטעון את מה שמחכה לך.');
      expect(text()).toContain('₪2,183');
      button('נסה שוב').click();
      expect(shell.refresh).toHaveBeenCalled();
    });
  });

  describe('area 2, התקופה', () => {
    it('the pending line, with the estimate only when some have one', async () => {
      await open('/home', { pending: { count: 4, estimatedCount: 3, estimate: 3342 } });
      expect(text()).toContain('ועוד 4 שמחכות לבדיקה, כ־₪3,342.00, שעדיין לא בסכום');
    });

    it('the pending line without an estimate', async () => {
      await open('/home', { pending: { count: 2, estimatedCount: 0, estimate: 0 } });
      expect(text()).toContain('ועוד 2 שמחכות לבדיקה, שעדיין לא בסכום');
    });

    it('a new user: "אין חשבוניות בתקופה" with the capture action', async () => {
      const empty = period({ invoiceCount: 0 });
      await open('/home', { total: 0, preVat: 0, vat: 0, categories: [], suppliers: [] }, [empty]);
      expect(text()).toContain('אין חשבוניות בתקופה');
      expect(text()).toContain('הכול מעודכן');
      // The capture action: "העלה חשבוניות", or "הוסף חשבונית" at a phone's width.
      expect(el().querySelector('.period-empty button')?.textContent).toMatch(
        /העלה חשבוניות|הוסף חשבונית/,
      );
      expect(el().querySelector('.period-actions')).toBeNull();
      expect(el().querySelector('.period-line')).toBeNull();
    });

    it('a summary error: each of areas 2–4 offers "נסה שוב"; area 1 still shows', async () => {
      shell.waitingItems.set([waitingItem()]);
      await harness.navigateByUrl('/home');
      http.expectOne('/api/periods').flush([DEC]);
      await stable();
      http
        .expectOne('/api/periods/2026-12-01/summary')
        .flush('boom', { status: 500, statusText: 'Server Error' });
      await stable();
      expect(el().querySelectorAll('app-page-state[data-state="error"]').length).toBe(3);
      expect(el().querySelectorAll('.waiting-list > li').length).toBe(1);

      button('נסה שוב').click();
      await stable();
      http.expectOne('/api/periods/2026-12-01/summary').flush(summary(DEC));
      await stable();
      expect(text()).toContain('₪2,183');
    });

    it('export: the confirmation names the file, the format and the count; one request', async () => {
      await open('/home');
      button('ייצוא לרו״ח').click();
      await stable();
      const message = document.querySelector('dialog[open] .period-export-message')?.textContent;
      expect(message).toContain('"חשבוניות דצמבר 2026.xlsx"');
      expect(message).toContain('Excel');
      expect(message).toContain('4 שורות');

      const confirm = dialogButton('הורד את הקובץ');
      confirm.click();
      confirm.click();
      await stable();
      const req = http.expectOne('/api/periods/2026-12-01/export');
      expect(req.request.method).toBe('POST');
      const after = { ...DEC, state: 'awaiting-send' as const, exportedAt: '2026-12-08T10:00:00Z' };
      req.flush({ period: after, rows: [], pendingLeftOut: 0 });
      await settle();
      expect(file.download).toHaveBeenCalledOnceWith([], 'חשבוניות דצמבר 2026.xlsx');
      expect(text()).toContain('הקובץ הורד ב־8/12');
    });

    it('an upload re-reads the periods and the summary in place, with no loading state', async () => {
      await open('/home');
      expect(text()).toContain('₪2,183');

      shell.documentsChanged$.next(7);
      await stable();
      // While the new summary is on its way, the figures stay and nothing shows as loading.
      expect(text()).toContain('₪2,183');
      expect(el().querySelector('app-page-state[data-state="loading"]')).toBeNull();

      http.expectOne('/api/periods').flush([{ ...DEC, pendingCount: 1 }, NOV]);
      http
        .expectOne('/api/periods/2026-12-01/summary')
        .flush(
          summary(
            { ...DEC, pendingCount: 1 },
            { pending: { count: 1, estimatedCount: 1, estimate: 500 } },
          ),
        );
      await stable();
      expect(el().querySelector('.period-pending')?.textContent).toContain('₪500');
      expect(el().querySelector('.period-line-sentence')?.textContent).toContain('מחכה לבדיקה');
    });

    it('a 409 on export reads the periods and the summary again', async () => {
      await open('/home');
      button('ייצוא לרו״ח').click();
      await stable();
      dialogButton('הורד את הקובץ').click();
      http
        .expectOne('/api/periods/2026-12-01/export')
        .flush({ title: 'Conflict' }, { status: 409, statusText: 'Conflict' });
      await settle();
      const now = {
        ...DEC,
        state: 'sent' as const,
        exportedAt: '2026-12-02T10:00:00Z',
        sentAt: '2026-12-03',
      };
      http.expectOne('/api/periods/2026-12-01/summary').flush(summary(now, { total: 99 }));
      http.expectOne('/api/periods').flush([now, NOV]);
      await settle();
      expect(text()).toContain('סימנת שנשלחה ב־3/12');
      expect(text()).toContain('₪99');
      expect(TestBed.inject(ToastService).toasts()[0]?.text).toContain('מצב התקופה השתנה');
      expect(file.download).not.toHaveBeenCalled();
    });

    it('a file that fails to save still shows the recorded export, and says so', async () => {
      file.download.and.rejectWith(new Error('chunk failed'));
      await open('/home');
      button('ייצוא לרו״ח').click();
      await stable();
      dialogButton('הורד את הקובץ').click();
      const after = { ...DEC, state: 'awaiting-send' as const, exportedAt: '2026-12-08T10:00:00Z' };
      http
        .expectOne('/api/periods/2026-12-01/export')
        .flush({ period: after, rows: [], pendingLeftOut: 0 });
      await settle();
      expect(text()).toContain('הקובץ הורד ב־8/12');
      expect(TestBed.inject(ToastService).toasts()[0]?.text).toContain('הקובץ לא נשמר');
    });

    it('mark sent: today by default sends {}; a future date is refused', async () => {
      await open('/home?period=2026-11-01');
      button('סמן כנשלח').click();
      await stable();
      const input = document.querySelector<HTMLInputElement>('#period-sent-at')!;
      const today = input.value;
      expect(input.max).toBe(today);

      input.value = '2099-01-01';
      input.dispatchEvent(new Event('input'));
      await stable();
      expect(document.querySelector('#period-sent-at-error')?.textContent).toContain('בעתיד');
      expect(dialogButton('סמן כנשלח').disabled).toBeTrue();

      input.value = today;
      input.dispatchEvent(new Event('input'));
      await stable();
      dialogButton('סמן כנשלח').click();
      const req = http.expectOne('/api/periods/2026-11-01/sent');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({});
      req.flush({ ...NOV, state: 'sent', sentAt: today });
      await settle();
      expect(text()).toContain('נשלחה לרו״ח');
    });

    it("mark sent: the server's future-date refusal shows in the dialog, any other 400 is a toast", async () => {
      await open('/home?period=2026-11-01');
      button('סמן כנשלח').click();
      await stable();
      dialogButton('סמן כנשלח').click();
      http
        .expectOne('/api/periods/2026-11-01/sent')
        .flush({ errors: { SentAt: ['future'] } }, { status: 400, statusText: 'Bad Request' });
      await settle();
      expect(document.querySelector('#period-sent-at-error')?.textContent).toContain('בעתיד');

      dialogButton('סמן כנשלח').click();
      http
        .expectOne('/api/periods/2026-11-01/sent')
        .flush({ title: 'Bad Request' }, { status: 400, statusText: 'Bad Request' });
      await settle();
      expect(TestBed.inject(ToastService).toasts()[0]?.text).toContain('הסימון נכשל');
    });

    it('mark sent on an edited date sends it', async () => {
      await open('/home?period=2026-11-01');
      button('סמן כנשלח').click();
      await stable();
      const input = document.querySelector<HTMLInputElement>('#period-sent-at')!;
      input.value = '2026-11-13';
      input.dispatchEvent(new Event('input'));
      await stable();
      dialogButton('סמן כנשלח').click();
      const req = http.expectOne('/api/periods/2026-11-01/sent');
      expect(req.request.body).toEqual({ sentAt: '2026-11-13' });
      req.flush({ ...NOV, state: 'sent', sentAt: '2026-11-13' });
      await settle();
      expect(text()).toContain('סימנת שנשלחה ב־13/11');
    });

    it('sent: "ביטול סימון" confirms, then sends DELETE', async () => {
      const sent = { ...NOV, state: 'sent' as const, sentAt: '2026-11-13' };
      await open('/home?period=2026-11-01', {}, [DEC, sent]);
      const unmark = button('ביטול סימון');
      expect(unmark.classList).toContain('period-link-button');
      unmark.click();
      await stable();
      dialogButton('בטל את הסימון').click();
      const req = http.expectOne('/api/periods/2026-11-01/sent');
      expect(req.request.method).toBe('DELETE');
      req.flush({ ...NOV });
      await settle();
      expect(text()).toContain('ממתינה לשליחה');
    });

    it('changed: "מה השתנה" opens the invoices with the VAT difference', async () => {
      const changed: PeriodDto = {
        ...NOV,
        changed: true,
        previousSentAt: '2026-11-13',
        vatDifference: 9,
        changes: [
          {
            kind: 'added',
            invoiceId: 31,
            totalBefore: null,
            totalAfter: 118,
            vatBefore: null,
            vatAfter: 18,
            vatDifference: 18,
          },
          {
            kind: 'fixed',
            invoiceId: 32,
            totalBefore: 100,
            totalAfter: 118,
            vatBefore: 15,
            vatAfter: 18,
            vatDifference: 3,
          },
          {
            kind: 'deleted',
            invoiceId: 33,
            totalBefore: 59,
            totalAfter: null,
            vatBefore: 12,
            vatAfter: null,
            vatDifference: -12,
          },
        ],
      };
      await open('/home?period=2026-11-01', {}, [DEC, changed]);
      expect(text()).toContain('השתנתה מאז הייצוא');
      expect(text()).toContain('1 נוספה, 1 תוקנה ו־1 נמחקה מאז הייצוא ב־12/11');
      expect(text()).toContain('שליחה קודמת: 13/11');
      const toggle = button('מה השתנה');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      toggle.click();
      await stable();
      const list = el().querySelector('#period-changes')!;
      expect(list.hasAttribute('hidden')).toBeFalse();
      const links = [...list.querySelectorAll('a')].map((a) => a.getAttribute('href'));
      expect(links).toEqual(['/invoices/31', '/invoices/32']);
      expect(list.textContent).toContain('נמחקה');
      expect(list.textContent).toContain('הפרש המע״מ מאז הייצוא');
      expect(button('ייצוא מעודכן')).toBeDefined();
    });
  });

  describe('area 3, comparison', () => {
    it('no earlier period: the sentence and no chart', async () => {
      await open('/home', {
        comparison: {
          days: 8,
          partial: true,
          current: 100,
          average: null,
          periodsUsed: 0,
          bars: [],
        },
      });
      expect(text()).toContain('אין עדיין תקופות קודמות להשוואה.');
      expect(el().querySelector('app-chart')).toBeNull();
    });

    it('one earlier period: the chart, the sentence and every value as text', async () => {
      await open('/home');
      expect(text()).toContain('+12% מהתקופה הקודמת, באותו מספר ימים');
      expect(el().querySelector('app-chart')).not.toBeNull();
      const values = [...el().querySelectorAll('.home-comparison ul.sr-only li')].map(
        (li) => li.textContent,
      );
      // The earlier bar's dark part is what the sentence compares (D-30 A2): its first 8 days.
      expect(values).toEqual([
        'נובמבר 2026: ₪3,000.00 (8 הימים הראשונים: ₪1,950.00)',
        'דצמבר 2026: ₪2,183.75 (עד היום)',
      ]);
      expect(text()).toContain('בכהה: 8 הימים הראשונים של כל תקופה, שאותם משווים');
    });

    it('five earlier periods, and a fall as a negative percentage', async () => {
      const bars = ['07', '08', '09', '10', '11', '12'].map((m) => ({
        start: `2026-${m}-01`,
        end: `2026-${m}-28`,
        total: 1000,
        partial: false,
        sameDays: null,
      }));
      await open('/home', {
        comparison: { days: 31, partial: false, current: 920, average: 1000, periodsUsed: 5, bars },
      });
      expect(text()).toContain('−8% מהממוצע של 5 התקופות הקודמות');
      expect(text()).not.toContain('באותו מספר ימים');
      expect(text()).not.toContain('בכהה');
      expect(el().querySelectorAll('.home-comparison ul.sr-only li').length).toBe(6);
    });
  });

  describe('area 4, לאן הלך הכסף', () => {
    it('categories with "אחר" and "ללא קטגוריה"; supplier and all-invoices links', async () => {
      await open('/home');
      const area = el().querySelector('.home-money')!;
      expect(area.textContent).toContain('דלק');
      expect(area.textContent).toContain('אחר');
      expect(area.textContent).toContain('ללא קטגוריה');
      const hrefs = [...area.querySelectorAll('a')].map((a) => a.getAttribute('href'));
      expect(hrefs).toContain('/invoices?supplierId=20&period=2026-12-01');
      expect(hrefs).toContain('/invoices?period=2026-12-01');
      expect(area.textContent).toContain('כל 4 החשבוניות של התקופה ←');
    });

    it('no categories: one line', async () => {
      await open('/home', { categories: [], suppliers: [] });
      expect(el().querySelector('.home-money')?.textContent).toContain(
        'אין עדיין הוצאות מאושרות בתקופה.',
      );
    });
  });
});
