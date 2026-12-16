import {
  ChangeDetectionStrategy,
  Component,
  input,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { COPY } from '../../../core/copy/he';
import { Device, PHONE_QUERY } from '../../../layout/shell/device';
import { ShellBack, ShellState } from '../../../layout/shell/shell-state';
import { DocumentViewer } from '../../../shared/components/document-viewer/document-viewer';
import {
  ExtractedData,
  InvoiceDetailDto,
} from '../../../shared/data-access/invoices/invoice.model';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { WaitingRef } from '../data-access/next-document';
import { InvoicePage, SHEET_QUERY, SHORT_QUERY } from './invoice-page';
import { unsavedChangesGuard } from './unsaved-changes.guard';

@Component({
  selector: 'app-document-viewer',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubViewer {
  readonly documentId = input<number | null | undefined>(null);
  readonly invoiceId = input<number | null | undefined>(null);
  readonly label = input('');
}

@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class Blank {}

class FakeShell {
  readonly waitingItems = signal<readonly WaitingRef[]>([]);
  readonly waitingLoad = signal<'loading' | 'ready' | 'error'>('ready');
  readonly back = signal<ShellBack | null>({ route: '/home', label: COPY.shell.backToHome });
  readonly documentsChanged$ = new Subject<unknown>();
}

const copy = COPY.invoice;

const DRAFT: ExtractedData = {
  uploadedDocumentId: 4,
  supplierId: 1,
  supplierName: 'ספק לדוגמה',
  supplierTaxId: '517654323',
  invoiceNumber: 'A-1',
  invoiceDate: '2026-12-10',
  subtotal: 100,
  vatAmount: 18,
  total: 118,
  currency: 'ILS',
  items: [{ name: 'עט', unitPrice: 50, quantity: 2, lineTotal: 100 }],
  checks: [],
};

const DETAIL: InvoiceDetailDto = {
  id: 13,
  invoiceNumber: 'A-1',
  invoiceDate: '2026-12-10',
  status: 'Approved' as InvoiceDetailDto['status'],
  documentType: null,
  supplierId: 1,
  supplierName: 'ספק לדוגמה',
  categoryId: null,
  itemsTotal: 100,
  subtotal: 100,
  vatAmount: 18,
  total: 118,
  currency: 'ILS',
  allocationNumber: null,
  dueDate: null,
  isPaid: false,
  hasFile: true,
  uploadedDocumentId: 4,
  fieldSources: null,
  items: [{ id: 1, name: 'עט', unitPrice: 50, quantity: 2, categoryId: null } as never],
};

const SUPPLIERS = [{ id: 1, name: 'ספק לדוגמה', taxId: '517654323' }];

describe('InvoicePage', () => {
  let http: HttpTestingController;
  let shell: FakeShell;
  // Karma's frame decides by default, as the real Device does; a test can switch it.
  const phone = signal(false);
  // Karma's frame is short (below 560px); the page is tested at a tall one unless a test says so.
  let short = false;
  let harness: RouterTestingHarness;
  let toasts: jasmine.SpyObj<ToastService>;
  let signedIn: object | null;

  beforeEach(async () => {
    shell = new FakeShell();
    signedIn = { username: 'demo' };
    phone.set(matchMedia(PHONE_QUERY).matches);
    short = false;
    const realMatchMedia = window.matchMedia.bind(window);
    const stub = (matches: boolean) =>
      ({
        matches,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList;
    spyOn(window, 'matchMedia').and.callFake((query: string) =>
      query === SHORT_QUERY
        ? stub(short)
        : query === SHEET_QUERY
          ? stub(phone() || short)
          : realMatchMedia(query),
    );
    toasts = jasmine.createSpyObj<ToastService>('ToastService', ['show']);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          {
            path: 'review/:documentId',
            component: InvoicePage,
            data: { entry: 'review' },
            canDeactivate: [unsavedChangesGuard],
          },
          {
            path: 'invoices/new',
            component: InvoicePage,
            data: { entry: 'new' },
            canDeactivate: [unsavedChangesGuard],
          },
          {
            path: 'invoices/:id',
            component: InvoicePage,
            data: { entry: 'saved' },
            canDeactivate: [unsavedChangesGuard],
          },
          { path: 'home', component: Blank },
          { path: 'invoices', component: Blank },
        ]),
        { provide: ShellState, useValue: shell },
        { provide: ToastService, useValue: toasts },
        { provide: AuthService, useValue: { getCurrentUser: () => signedIn } },
        { provide: Device, useValue: { phone } },
      ],
    });
    TestBed.overrideComponent(InvoicePage, {
      remove: { imports: [DocumentViewer] },
      add: { imports: [StubViewer] },
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    // The debounced duplicate lookup (D-30 A1) is covered in the editor spec and the review e2e.
    http.match((r) => r.url.endsWith('/invoices/duplicate'));
    http.verify();
  });

  const el = () => harness.fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  const url = () => TestBed.inject(Router).url;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  };
  const primary = () => el().querySelector('.ip-primary') as HTMLButtonElement;
  const buttons = (label: string) =>
    Array.from(el().querySelectorAll('button')).filter((b) => b.textContent?.trim() === label);

  function flushLists() {
    http.expectOne('/api/suppliers').flush(SUPPLIERS);
    http.expectOne('/api/categories').flush([]);
  }
  function flushThresholds() {
    http.expectOne('/api/rules/allocation-thresholds').flush([]);
  }

  async function openReview(id = 4, draft: ExtractedData = DRAFT) {
    const nav = harness.navigateByUrl(`/review/${id}`);
    await settle();
    http.expectOne(`/api/ocr/draft/${id}`).flush({ ...draft, uploadedDocumentId: id });
    flushLists();
    flushThresholds();
    await nav;
    await settle();
  }

  async function openSaved(detail: InvoiceDetailDto = DETAIL) {
    const nav = harness.navigateByUrl(`/invoices/${detail.id}`);
    await settle();
    http.expectOne(`/api/invoices/${detail.id}`).flush(detail);
    flushLists();
    flushThresholds();
    http.expectOne('/api/periods').flush([]);
    await nav;
    await settle();
  }

  describe('"לבדיקה"', () => {
    it('shows the draft, the mode and "the last one" wording', async () => {
      shell.waitingItems.set([{ id: 4, status: 'to-review' }]);
      await openReview();
      expect(text()).toContain(copy.toReview);
      expect(text()).toContain(COPY.status.allMatch);
      expect(buttons(copy.actions.approve).length).toBeGreaterThan(0);
    });

    it('reads "אשר והמשך לבאה" while others wait', async () => {
      shell.waitingItems.set([
        { id: 4, status: 'to-review' },
        { id: 3, status: 'to-review' },
      ]);
      await openReview();
      // "אשר והמשך" on a phone, as in Karma's narrow frame; "אשר והמשך לבאה" wider.
      expect(primary().textContent).toContain(copy.actions.approveNextShort);
    });

    it('never reads "אשר" while the waiting list is still loading (T-8 qq)', async () => {
      shell.waitingLoad.set('loading');
      await openReview();
      expect(primary().textContent).toContain(copy.actions.approveNextShort);
    });

    it('shows the amounts with two decimals (B6)', async () => {
      await openReview(4, { ...DRAFT, subtotal: 847.37, vatAmount: 152.53, total: 999.9 });
      const total = el().querySelector('#inv-total') as HTMLInputElement;
      expect(total.value).toBe('999.90');

      total.focus();
      total.value = '12.5';
      total.dispatchEvent(new Event('input'));
      await settle();
      expect(total.value).toBe('12.5');
      total.dispatchEvent(new Event('blur'));
      expect(total.value).toBe('12.50');
    });

    it('approves once on a double click, then opens the next one waiting', async () => {
      shell.waitingItems.set([
        { id: 5, status: 'to-review' },
        { id: 4, status: 'to-review' },
        { id: 3, status: 'to-review' },
      ]);
      await openReview();

      const approve = primary();
      approve.click();
      approve.click();
      await settle();

      const sent = http.expectOne('/api/ocr/validate');
      expect(sent.request.body).toEqual(
        jasmine.objectContaining({ uploadedDocumentId: 4, supplierId: 1, invoiceNumber: 'A-1' }),
      );
      sent.flush({ invoiceId: 20 });
      await settle();
      http.expectOne('/api/documents/waiting').flush([
        { id: 5, status: 'to-review' },
        { id: 3, status: 'to-review' },
      ]);
      await settle();

      expect(url()).toBe('/review/3');
      expect(toasts.show).toHaveBeenCalledWith({ text: copy.approvedMore(2) });
      http.expectOne('/api/ocr/draft/3').flush({ ...DRAFT, uploadedDocumentId: 3 });
      flushLists();
      flushThresholds();
      await settle();
    });

    it('a failed re-read of the waiting list is not "the last one" (T-8 pp)', async () => {
      shell.waitingItems.set([
        { id: 4, status: 'to-review' },
        { id: 3, status: 'to-review' },
      ]);
      await openReview();

      primary().click();
      await settle();
      http.expectOne('/api/ocr/validate').flush({ invoiceId: 20 });
      await settle();
      http.expectOne('/api/documents/waiting').flush(null, { status: 500, statusText: 'Error' });
      await settle();

      expect(toasts.show).not.toHaveBeenCalledWith({ text: copy.lastApproved });
      expect(url()).toBe('/review/3');
      http.expectOne('/api/ocr/draft/3').flush({ ...DRAFT, uploadedDocumentId: 3 });
      flushLists();
      flushThresholds();
      await settle();
    });

    it('asks before leaving with edits: "הישאר" keeps them, "צא" leaves (B2)', async () => {
      await openReview();
      const router = TestBed.inject(Router);
      const date = el().querySelector('#inv-date') as HTMLInputElement;
      date.value = '2026-12-11';
      date.dispatchEvent(new Event('input'));
      await settle();

      const dialogButton = (label: string) =>
        Array.from(el().querySelectorAll('dialog[open] button')).find(
          (b) => b.textContent?.trim() === label,
        ) as HTMLButtonElement;
      // Not settle(): the app isn't stable while a navigation waits for the answer.
      const render = () => new Promise((resolve) => setTimeout(resolve, 20));

      const stay = router.navigateByUrl('/home');
      await render();
      expect(text()).toContain(copy.leave.title);
      dialogButton(copy.leave.stay).click();
      expect(await stay).toBeFalse();
      await settle();
      expect(url()).toBe('/review/4');
      expect((el().querySelector('#inv-date') as HTMLInputElement).value).toBe('2026-12-11');

      const leave = router.navigateByUrl('/home');
      await render();
      dialogButton(copy.leave.confirm).click();
      expect(await leave).toBeTrue();
      expect(url()).toBe('/home');
    });

    it('signed out with edits, leaves without asking', async () => {
      await openReview();
      const number = el().querySelector('#inv-number') as HTMLInputElement;
      number.value = 'A-2';
      number.dispatchEvent(new Event('input'));
      await settle();

      signedIn = null;
      expect(await TestBed.inject(Router).navigateByUrl('/home')).toBeTrue();
    });

    it('goes back with "the last one" toast after the last one', async () => {
      shell.waitingItems.set([{ id: 4, status: 'to-review' }]);
      await openReview();

      buttons(copy.actions.approve)[0].click();
      await settle();
      http.expectOne('/api/ocr/validate').flush({ invoiceId: 20 });
      await settle();
      http.expectOne('/api/documents/waiting').flush([]);
      await settle();

      expect(toasts.show).toHaveBeenCalledWith({ text: copy.lastApproved });
      expect(url()).toBe('/home');
    });

    it('sends a new supplier by name and ח.פ., with no dialog', async () => {
      await openReview(4, { ...DRAFT, supplierId: null, supplierName: 'ספק חדש' });
      expect(text()).toContain(copy.fields.newSupplier);

      buttons(copy.actions.approve)[0].click();
      await settle();
      const sent = http.expectOne('/api/ocr/validate');
      expect(sent.request.body).toEqual(
        jasmine.objectContaining({
          supplierId: null,
          supplierName: 'ספק חדש',
          supplierTaxId: '517654323',
        }),
      );
      sent.flush({ invoiceId: 20 });
      await settle();
      http.expectOne('/api/documents/waiting').flush([]);
      await settle();
    });

    it('lists every warning at the top, one at a time, and never blocks', async () => {
      await openReview(4, {
        ...DRAFT,
        supplierId: null,
        supplierTaxId: '999999999',
        total: 120,
        checks: [{ code: 'totals-mismatch' }, { code: 'tax-id-check-digit' }],
      });
      expect(text()).toContain(COPY.status.toCheck(2));
      expect(text()).toContain(copy.warnings.position(1, 2));
      expect(text()).toContain(copy.warnings.canApprove);

      (el().querySelector(`[aria-label="${copy.warnings.next}"]`) as HTMLButtonElement).click();
      await settle();
      expect(text()).toContain(copy.warnings.position(2, 2));

      buttons(copy.warnings.goTo)[0].click();
      await new Promise((resolve) => setTimeout(resolve));
      // A new supplier: its ח.פ. is the field to fix.
      expect(document.activeElement?.id).toBe('inv-supplier-tax-id');
    });

    it('stops at a missing number before sending', async () => {
      await openReview(4, { ...DRAFT, invoiceNumber: '' });
      buttons(copy.actions.approve)[0].click();
      await settle();
      http.expectNone('/api/ocr/validate');
      expect(text()).toContain(copy.errors.numberRequired);
    });

    it('deletes the document after the confirmation', async () => {
      await openReview();
      buttons(copy.actions.delete)[0].click();
      await settle();
      expect(text()).toContain(copy.deleteConfirm.message);

      const confirm = Array.from(el().querySelectorAll('dialog button')).find(
        (b) => b.textContent?.trim() === copy.actions.delete,
      ) as HTMLButtonElement;
      confirm.click();
      await settle();
      http.expectOne('/api/documents/4/reject').flush(null);
      await settle();
      expect(toasts.show).toHaveBeenCalledWith({ text: copy.deleted });
      expect(url()).toBe('/home');
    });
  });

  describe('a document that is not a draft (409)', () => {
    async function open409(body: object) {
      const nav = harness.navigateByUrl('/review/4');
      await settle();
      http.expectOne('/api/ocr/draft/4').flush(body, { status: 409, statusText: 'Conflict' });
      await nav;
      await settle();
    }

    it('waits while it is read, and loads once it is', async () => {
      await open409({ code: 'reading' });
      expect(text()).toContain(COPY.status.reading);

      shell.documentsChanged$.next(null);
      await settle();
      http.expectOne('/api/ocr/draft/4').flush({ ...DRAFT, uploadedDocumentId: 4 });
      flushLists();
      flushThresholds();
      await settle();
      expect(text()).toContain(copy.toReview);
    });

    it('keeps waiting after a failed poll', async () => {
      await open409({ code: 'reading' });

      shell.documentsChanged$.next(null);
      await settle();
      http.expectOne('/api/ocr/draft/4').flush(null, { status: 500, statusText: 'Server Error' });
      await settle();
      expect(text()).toContain(COPY.status.reading);

      // Still listening: the next change loads the draft.
      shell.documentsChanged$.next(null);
      await settle();
      http.expectOne('/api/ocr/draft/4').flush({ ...DRAFT, uploadedDocumentId: 4 });
      flushLists();
      flushThresholds();
      await settle();
      expect(text()).toContain(copy.toReview);
    });

    it('offers to retry, fill by hand or delete when the read failed', async () => {
      await open409({ code: 'failed', failureCode: 'unreadable' });
      expect(text()).toContain(COPY.status.failed);
      expect(text()).toContain(COPY.waiting.failure.unreadable);

      buttons(copy.actions.fillByHand)[0].click();
      await settle();
      flushLists();
      flushThresholds();
      await settle();
      expect(text()).toContain(copy.fields.supplier);

      // Filled by hand, it is approved like a draft, with the allocation worded "לא הוזן".
      expect(buttons(copy.actions.approve).length).toBeGreaterThan(0);
    });

    it('opens the invoice when it was already saved', async () => {
      await open409({ code: 'saved', invoiceId: 13 });
      expect(url()).toBe('/invoices/13');
      http.expectOne('/api/invoices/13').flush(DETAIL);
      flushLists();
      flushThresholds();
      http.expectOne('/api/periods').flush([]);
      await settle();
    });

    it('says it was deleted, with a way back', async () => {
      await open409({ code: 'rejected' });
      expect(text()).toContain(copy.states.rejected);
      expect(text()).toContain(COPY.shell.backToHome);
    });
  });

  describe('"שמורה"', () => {
    it('shows "שמור" only after a change, then saves and stays', async () => {
      await openSaved();
      expect(text()).toContain(copy.approved);
      expect(buttons(copy.actions.save).length).toBe(0);

      const number = el().querySelector('#inv-number') as HTMLInputElement;
      number.value = 'A-2';
      number.dispatchEvent(new Event('input'));
      await settle();
      const save = buttons(copy.actions.save);
      expect(save.length).toBeGreaterThan(0);

      save[0].click();
      save[0].click();
      await settle();
      const put = http.expectOne('/api/invoices/13');
      expect(put.request.method).toBe('PUT');
      expect(put.request.body.invoiceNumber).toBe('A-2');
      put.flush({ ...DETAIL, invoiceNumber: 'A-2' });
      await settle();
      http.expectOne('/api/periods').flush([]);
      await settle();

      expect(url()).toBe('/invoices/13');
      expect(buttons(copy.actions.save).length).toBe(0);
      expect(toasts.show).toHaveBeenCalledWith({ text: copy.changesSaved });

      // Saved: leaving doesn't ask.
      expect(await TestBed.inject(Router).navigateByUrl('/invoices')).toBeTrue();
    });

    it('says when the period was already exported', async () => {
      const nav = harness.navigateByUrl('/invoices/13');
      await settle();
      http.expectOne('/api/invoices/13').flush(DETAIL);
      flushLists();
      flushThresholds();
      http
        .expectOne('/api/periods')
        .flush([{ start: '2026-12-01', end: '2026-12-31', exportedAt: '2026-12-12T10:00:00Z' }]);
      await nav;
      await settle();
      expect(text()).toContain(copy.exportedNote);
    });

    it('shows "no file" and one column for an invoice entered by hand', async () => {
      await openSaved({ ...DETAIL, hasFile: false, uploadedDocumentId: null });
      expect(text()).toContain(copy.noFile);
      expect(el().querySelector('app-document-viewer')).toBeNull();
    });
  });

  describe('the phone sheet (R5.3)', () => {
    const sheet = () => el().querySelector('app-fields-sheet');
    const handle = () => el().querySelector('.fs-handle') as HTMLButtonElement;

    it('puts the checks, the fields and the actions in a sheet under the original', async () => {
      phone.set(true);
      await openReview();
      expect(el().querySelector('app-invoice-page')!.classList).toContain('is-sheet');
      const body = sheet()!.querySelector('.fs-body')!;
      expect(body.querySelector('.ip-allmatch')).not.toBeNull();
      expect(body.querySelector('app-invoice-fields')).not.toBeNull();
      const bar = sheet()!.querySelector('.ip-sheet-bar')!;
      expect(bar.querySelector('.ip-primary')).not.toBeNull();
      expect(bar.textContent).toContain(copy.actions.delete);
      expect(el().querySelector('.ip-fields')).toBeNull();
      // The original comes first, above the sheet.
      expect(el().querySelector('.ip-body')!.firstElementChild!.matches('.ip-original')).toBeTrue();
    });

    it('switches between half and full with the handle', async () => {
      phone.set(true);
      await openReview();
      expect(handle().getAttribute('aria-expanded')).toBe('false');
      expect(handle().getAttribute('aria-label')).toBe(copy.sheet.expand);
      handle().click();
      await settle();
      expect(handle().getAttribute('aria-expanded')).toBe('true');
      expect(handle().getAttribute('aria-label')).toBe(copy.sheet.collapse);
    });

    it('a saved invoice: "שמור" in the bar only after a change', async () => {
      phone.set(true);
      await openSaved();
      const bar = () => sheet()!.querySelector('.ip-sheet-bar')!;
      expect(bar().textContent?.trim()).toBe('');
      const number = el().querySelector('#inv-number') as HTMLInputElement;
      number.value = 'A-2';
      number.dispatchEvent(new Event('input'));
      await settle();
      expect(bar().textContent).toContain(copy.actions.save);
    });

    it('no file: no sheet, one column', async () => {
      phone.set(true);
      await openSaved({ ...DETAIL, hasFile: false, uploadedDocumentId: null });
      expect(sheet()).toBeNull();
      expect(el().querySelector('.ip-body-single .ip-fields')).not.toBeNull();
    });

    it('a short screen: opens full, with the original folded to its strip', async () => {
      phone.set(false);
      short = true;
      await openReview();
      expect(handle().getAttribute('aria-expanded')).toBe('true');
      const toggle = el().querySelector('.ip-original-toggle') as HTMLButtonElement;
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.textContent).toContain(copy.showOriginal);
    });

    it('from 768px: no sheet', async () => {
      phone.set(false);
      await openReview();
      expect(sheet()).toBeNull();
      expect(el().querySelector('.ip-fields .ip-actions-bottom')).not.toBeNull();
    });

    // The query itself, at real sizes: an iframe's media queries see its own viewport.
    it('SHEET_QUERY: phones, a phone on its side, short windows; not a tablet or desktop', () => {
      const matchesAt = (width: number, height: number) => {
        const frame = document.createElement('iframe');
        frame.style.cssText = `position: fixed; border: 0; width: ${width}px; height: ${height}px`;
        document.body.appendChild(frame);
        try {
          return frame.contentWindow!.matchMedia(SHEET_QUERY).matches;
        } finally {
          frame.remove();
        }
      };
      // The phone, upright and on its side.
      expect(matchesAt(360, 740)).toBeTrue();
      expect(matchesAt(390, 844)).toBeTrue();
      expect(matchesAt(844, 390)).toBeTrue();
      expect(matchesAt(932, 430)).toBeTrue();
      // Narrow but tall, and short below desktop width.
      expect(matchesAt(767, 1024)).toBeTrue();
      expect(matchesAt(1023, 559)).toBeTrue();
      // Tablets, upright and on their side, and desktop: the column layout.
      expect(matchesAt(768, 1024)).toBeFalse();
      expect(matchesAt(1024, 600)).toBeFalse();
      expect(matchesAt(1024, 768)).toBeFalse();
      expect(matchesAt(1023, 560)).toBeFalse();
      expect(matchesAt(1180, 820)).toBeFalse();
      expect(matchesAt(1440, 900)).toBeFalse();
    });
  });

  describe('manual entry', () => {
    it('creates the invoice on the first save, then becomes it', async () => {
      const nav = harness.navigateByUrl('/invoices/new');
      await settle();
      flushLists();
      flushThresholds();
      await nav;
      await settle();
      expect(text()).toContain(copy.titleNew);

      const set = (id: string, value: string) => {
        const input = el().querySelector(`#${id}`) as HTMLInputElement;
        input.value = value;
        input.dispatchEvent(new Event('input'));
      };
      set('inv-supplier-name', 'ספק ידני');
      set('inv-number', '77');
      set('inv-total', '50');
      await settle();
      // The button is "שמור", so the hint says "כשתשמור" (T-8 rr).
      expect(text()).toContain(copy.fields.newSupplierOnSave);

      buttons(copy.actions.save)[0].click();
      await settle();
      const post = http.expectOne('/api/invoices');
      expect(post.request.method).toBe('POST');
      expect(post.request.body).toEqual(
        jasmine.objectContaining({
          supplierName: 'ספק ידני',
          invoiceNumber: '77',
          total: 50,
          items: [],
        }),
      );
      post.flush({ ...DETAIL, id: 30, hasFile: false });
      await settle();

      expect(url()).toBe('/invoices/30');
      http.expectOne('/api/invoices/30').flush({ ...DETAIL, id: 30, hasFile: false });
      flushLists();
      flushThresholds();
      http.expectOne('/api/periods').flush([]);
      await settle();
    });
  });
});
