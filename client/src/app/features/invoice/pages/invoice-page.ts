import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  Signal,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  Observable,
  Subscription,
  catchError,
  forkJoin,
  interval,
  map,
  merge,
  of,
  switchMap,
} from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { COPY } from '../../../core/copy/he';
import { parseHttpError } from '../../../core/http/problem-details';
import { Category } from '../../../shared/data-access/categories/category.model';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import { DocumentService } from '../../../shared/data-access/documents/document.service';
import {
  DraftConflictCode,
  InvoiceDetailDto,
  ReadFailureCode,
} from '../../../shared/data-access/invoices/invoice.model';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import { DocumentViewer } from '../../../shared/components/document-viewer/document-viewer';
import { Alert } from '../../../shared/ui/alert/alert';
import { BottomSheet } from '../../../shared/ui/bottom-sheet/bottom-sheet';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { Menu, MenuItem } from '../../../shared/ui/menu/menu';
import { PageState } from '../../../shared/ui/page-state/page-state';
import { StatusPill } from '../../../shared/ui/status-pill/status-pill';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { Device, PHONE_QUERY } from '../../../layout/shell/device';
import { ShellState } from '../../../layout/shell/shell-state';
import { FieldsSheet } from '../components/fields-sheet';
import { FIELD_IDS, InvoiceFields, lineFieldId } from '../components/invoice-fields';
import { InvoiceWarning } from '../data-access/check-messages';
import { watchDuplicate } from '../data-access/duplicate-check';
import { InvoiceApi } from '../data-access/invoice-api';
import { EditorKind, InvoiceEditor } from '../data-access/invoice-editor';
import {
  DraftField,
  InvoiceDraft,
  draftFromDetail,
  draftFromExtracted,
  emptyDraft,
  fieldOfServerKey,
  toSaveRequest,
  toValidatePayload,
  validateDraft,
} from '../data-access/invoice-draft';
import { nextToReview, othersToReview } from '../data-access/next-document';

/** How the route opened the screen (app.routes.ts `data.entry`). */
export type InvoiceEntry = 'review' | 'saved' | 'new';

/** While a document is being read, its draft is asked for again this often, besides OcrFinished. */
export const READING_POLL_MS = 4000;

/**
 * A phone on its side, or any short window below desktop width: the original folds to its
 * "הצג מקור" strip and the sheet takes the height (R5.3).
 */
export const SHORT_QUERY = '(max-width: 1023.98px) and (max-height: 559.98px)';

/**
 * The one rule for the phone's sheet (R5.3): a phone (below 768 wide) or a short screen below
 * desktop width. A phone on its side is about 844×390: wider than 768 but with no room for the
 * original beside or above the fields, so it gets the phone's layout, not the tablet's. A
 * landscape tablet (1024×768 and up) matches neither. The page, the sheet and its action bar all
 * follow this one query, through `sheetMode` and the page's `is-sheet` class. Its twin in CSS is
 * the phone's field marks in shared/ui/field/field.css (CSS can't read this constant): keep the
 * two equal.
 */
export const SHEET_QUERY = `${PHONE_QUERY}, ${SHORT_QUERY}`;

/** Whether `query` matches, for as long as the calling component lives. */
function matchMediaSignal(query: string): Signal<boolean> {
  const list = globalThis.matchMedia?.(query);
  const value = signal(list?.matches ?? false);
  const onChange = (event: MediaQueryListEvent) => value.set(event.matches);
  list?.addEventListener('change', onChange);
  inject(DestroyRef).onDestroy(() => list?.removeEventListener('change', onChange));
  return value.asReadonly();
}

/** What the screen shows. */
type View =
  | { kind: 'loading' }
  | { kind: 'reading'; documentId: number }
  | { kind: 'failed'; documentId: number; failureCode: ReadFailureCode }
  | { kind: 'rejected'; documentId: number }
  | { kind: 'error'; message: string }
  | {
      kind: 'edit';
      editor: InvoiceEditor;
      /** The uploaded document (review, filled by hand), else null. */
      documentId: number | null;
      /** The saved invoice, else null. */
      invoiceId: number | null;
      /** The original file to show beside the fields. */
      file: { documentId: number } | { invoiceId: number } | null;
      title: string;
    };

function narrow<K extends View['kind']>(view: View, kind: K): Extract<View, { kind: K }> | null {
  return view.kind === kind ? (view as Extract<View, { kind: K }>) : null;
}

/** The local date, "YYYY-MM-DD". */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The `code` (and the values that come with it) of a ProblemDetails body, if any. */
function problemCode(err: unknown): { code?: string; failureCode?: string; invoiceId?: number } {
  if (!(err instanceof HttpErrorResponse) || !err.error || typeof err.error !== 'object') return {};
  return err.error as { code?: string; failureCode?: string; invoiceId?: number };
}

/**
 * The invoice screen (spec §4.3, R5.1–R5.2): one screen in two modes.
 *
 * - `/review/:documentId`, "לבדיקה": a document's draft. "אשר והמשך לבאה" approves it and opens the
 *   next one waiting; "מחק מסמך" rejects it. A document still being read, whose read failed, that
 *   was already saved or deleted shows that instead (the draft's 409 `code`).
 * - `/invoices/:id`, "שמורה": an approved invoice. "שמור" shows only when something changed;
 *   delete is in the "⋯" menu.
 * - `/invoices/new`: an empty "לבדיקה" with no file; the first save creates the invoice and the
 *   URL becomes `/invoices/:id`.
 *
 * The fields' rules (the category prefill, the live checks, the marks) are in `InvoiceEditor`.
 */
@Component({
  selector: 'app-invoice-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    Alert,
    BottomSheet,
    ConfirmDialog,
    DocumentViewer,
    FieldsSheet,
    InvoiceFields,
    Menu,
    MenuItem,
    PageState,
    StatusPill,
  ],
  templateUrl: './invoice-page.html',
  styleUrl: './invoice-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-sheet]': 'sheetMode()',
    '[class.is-short]': 'short()',
    '(window:beforeunload)': 'onBeforeUnload($event)',
  },
})
export class InvoicePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(InvoiceApi);
  private readonly documents = inject(DocumentService);
  private readonly supplierService = inject(SupplierService);
  private readonly categoryService = inject(CategoryService);
  private readonly toasts = inject(ToastService);
  private readonly shell = inject(ShellState);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  protected readonly device = inject(Device);

  protected readonly copy = COPY.invoice;
  protected readonly status = COPY.status;
  protected readonly common = COPY.common;
  protected readonly failureReasons = COPY.waiting.failure;

  readonly view = signal<View>({ kind: 'loading' });
  readonly entry = signal<InvoiceEntry>('review');

  readonly saving = signal(false);
  readonly deleting = signal(false);
  readonly retrying = signal(false);
  readonly confirmDelete = signal(false);
  readonly moreSheetOpen = signal(false);
  /**
   * Tablet and phone: the original above the fields can be hidden ("הסתר מקור"). With the sheet
   * on a short screen it starts folded; back on a tall one, shown.
   */
  readonly originalHidden = linkedSignal(() => this.sheetMode() && this.short());
  /** "פרטים נוספים" is open. */
  readonly moreOpen = signal(false);
  /** A message above the fields: a save or delete that failed, or a state that changed. */
  readonly banner = signal('');
  readonly fieldErrors = signal<Partial<Record<DraftField, string>>>({});
  /** The warning shown at the top, 0-based. */
  readonly warningIndex = signal(0);
  /** The invoice's date is in a period that was exported (G4-05 a). */
  readonly inExportedPeriod = signal(false);
  /** Set for one load: the next document slides in (R5.2). */
  readonly sliding = signal(false);
  /** "לצאת בלי לשמור?" is open (B2). */
  readonly confirmLeave = signal(false);

  /** A short screen below desktop width (a phone on its side). */
  readonly short = matchMediaSignal(SHORT_QUERY);
  /** A screen for the sheet (SHEET_QUERY). */
  private readonly sheetScreen = matchMediaSignal(SHEET_QUERY);
  /** The original, above the fields; the phone's sheet starts below it. */
  protected readonly originalEl = viewChild<ElementRef<HTMLElement>>('originalEl');

  private loadSub?: Subscription;
  private readingSub?: Subscription;
  /** The waiting list as it was when this document opened: the next one is chosen by its order. */
  private waitingBefore: readonly { id: number; status: string }[] = [];
  /**
   * Set just before the page itself navigates after a save, an approval or a delete: nothing is
   * lost, so the leave guard lets it through. Cleared on the next load.
   */
  private leaving = false;
  /** Answers the guard's pending question, while "לצאת בלי לשמור?" is open. */
  private answerLeave?: (leave: boolean) => void;

  // ---- Derived -------------------------------------------------------------------------------

  readonly editView = computed(() => narrow(this.view(), 'edit'));
  readonly readingView = computed(() => narrow(this.view(), 'reading'));
  readonly failedView = computed(() => narrow(this.view(), 'failed'));
  readonly errorView = computed(() => narrow(this.view(), 'error'));
  readonly editor = computed(() => this.editView()?.editor ?? null);

  /**
   * The fields in a sheet under the original (R5.3): on a phone, or a phone on its side, when there
   * is a file to compare with. Without one (manual entry), and while reading or after a failed
   * read, the screen keeps its one column.
   */
  readonly sheetMode = computed(() => !!this.editView()?.file && this.sheetScreen());

  /** Where a dead end leads back to: the shell's way back from this screen, else home. */
  readonly backTarget = computed(
    () => this.shell.back() ?? { route: '/home', label: COPY.shell.backToHome },
  );

  /** The current warning's place, 1-based. */
  readonly warningPosition = computed(
    () => Math.min(this.warningIndex(), Math.max(this.warnings().length - 1, 0)) + 1,
  );

  /** Approving a document ("לבדיקה"), as opposed to saving an invoice ("שמורה", manual entry). */
  readonly approving = computed(() => {
    const kind = this.editor()?.kind;
    return kind === 'draft' || kind === 'fill';
  });

  readonly warnings = computed<InvoiceWarning[]>(() => this.editor()?.warnings() ?? []);
  readonly currentWarning = computed(() => {
    const list = this.warnings();
    return list.length ? list[Math.min(this.warningIndex(), list.length - 1)] : null;
  });

  /** The primary action's words (spec §7). */
  readonly primaryLabel = computed(() => {
    const editor = this.editor();
    if (!editor) return '';
    if (this.saving())
      return this.approving() ? this.copy.actions.approving : this.copy.actions.saving;
    if (!this.approving()) return this.copy.actions.save;
    const view = this.view();
    const documentId = view.kind === 'edit' ? view.documentId : null;
    // Until the shell's waiting list loads (a direct link, a reload), assume others wait: "אשר"
    // would otherwise show for a moment and change (T-8 qq).
    const known = this.shell.waitingLoad() !== 'loading';
    if (known && !othersToReview(this.shell.waitingItems(), documentId))
      return this.copy.actions.approve;
    return this.device.phone() ? this.copy.actions.approveNextShort : this.copy.actions.approveNext;
  });

  /** "שמור" shows only when something changed; approving and manual entry always can. */
  readonly showPrimary = computed(() => {
    const editor = this.editor();
    if (!editor) return false;
    return editor.kind !== 'saved' || editor.changed();
  });

  /** Edits that would be lost by leaving: the form differs from what was loaded or last saved. */
  readonly dirty = computed(() => !!this.editor()?.changed());

  readonly modeLabel = computed(() =>
    this.editor()?.kind === 'saved' ? this.copy.approved : this.copy.toReview,
  );

  constructor() {
    this.route.data.pipe(takeUntilDestroyed()).subscribe((data) => {
      this.entry.set((data['entry'] as InvoiceEntry) ?? 'review');
    });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(() => this.load());
    this.destroyRef.onDestroy(() => {
      this.loadSub?.unsubscribe();
      this.readingSub?.unsubscribe();
      this.answerLeave?.(true);
    });
  }

  // ---- Leaving with changes (B2) -------------------------------------------------------------

  /**
   * The route guard's question (`canDeactivate`, app.routes.ts): leave at once when nothing would
   * be lost, else ask "לצאת בלי לשמור?" and leave on "צא".
   */
  canLeave(): boolean | Promise<boolean> {
    // Signed out (sign-out, an expired session): the edits can't be saved anyway, so never ask.
    if (this.leaving || !this.dirty() || !this.auth.getCurrentUser()) return true;
    // Another navigation while asking: the earlier one is answered "הישאר", the question stays.
    this.answerLeave?.(false);
    this.confirmLeave.set(true);
    return new Promise<boolean>((resolve) => (this.answerLeave = resolve));
  }

  /** "צא" (true) or "הישאר" (false). */
  leaveAnswered(leave: boolean): void {
    this.confirmLeave.set(false);
    // "צא" holds for a redirect that follows (a guard sending "/" on to "/home"): ask once.
    if (leave) this.leaving = true;
    const answer = this.answerLeave;
    this.answerLeave = undefined;
    answer?.(leave);
  }

  /** Closing or reloading the tab with edits: the browser's own prompt. */
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.leaving && this.dirty()) event.preventDefault();
  }

  /** Navigates after a save, an approval or a delete, past the leave guard. */
  private leaveTo(commands: unknown[], extras?: { replaceUrl: boolean }): void {
    this.leaving = true;
    this.router.navigate(commands, extras);
  }

  // ---- Load ----------------------------------------------------------------------------------

  /** Loads what the URL names. `quiet` keeps the current view until the answer arrives. */
  load(quiet = false): void {
    this.leaving = false;
    this.loadSub?.unsubscribe();
    this.readingSub?.unsubscribe();
    this.confirmDelete.set(false);
    // A question left open by a navigation that was replaced (an approval landing meanwhile).
    this.answerLeave?.(false);
    this.answerLeave = undefined;
    this.confirmLeave.set(false);
    this.fieldErrors.set({});
    this.warningIndex.set(0);
    this.inExportedPeriod.set(false);
    if (!quiet) {
      this.view.set({ kind: 'loading' });
      this.banner.set('');
    }

    const entry = this.entry();
    const params = this.route.snapshot.paramMap;
    if (entry === 'new') return this.loadNew();

    const raw = entry === 'review' ? params.get('documentId') : params.get('id');
    const id = Number(raw);
    if (!raw || !Number.isInteger(id) || id <= 0) {
      this.view.set({
        kind: 'error',
        message: entry === 'review' ? this.copy.states.documentNotFound : this.copy.states.notFound,
      });
      return;
    }
    if (entry === 'review') this.loadReview(id, quiet);
    else this.loadSaved(id);
  }

  private lists() {
    return {
      suppliers: this.supplierService.getAll(),
      categories: this.categoryService.getAll(),
    };
  }

  private loadNew(): void {
    this.loadSub = forkJoin(this.lists()).subscribe({
      next: ({ suppliers, categories }) => {
        this.showEditor('new', emptyDraft(localToday()), null, null, null, this.copy.titleNew, {
          suppliers,
          categories,
        });
      },
      error: (err) => this.showLoadError(err, this.copy.states.loadFailed),
    });
  }

  private loadReview(documentId: number, quiet: boolean): void {
    this.waitingBefore = this.shell.waitingItems();
    // The lists only once there is a draft: while it is being read, only the draft is asked for.
    const load$ = this.api
      .draft(documentId)
      .pipe(
        switchMap((draft) => forkJoin(this.lists()).pipe(map((lists) => ({ draft, ...lists })))),
      );
    this.loadSub = load$.subscribe({
      next: ({ draft, suppliers, categories }) => {
        const editor = this.showEditor(
          'draft',
          draftFromExtracted(draft),
          documentId,
          null,
          { documentId },
          draft.supplierName?.trim() || this.copy.title,
          { suppliers, categories },
        );
        // The server matched a supplier that isn't in the list (deleted since): treat it as new.
        if (
          editor.draft().supplierId != null &&
          !suppliers.some((s) => s.id === editor.draft().supplierId)
        ) {
          editor.selectSupplier(null);
        }
      },
      error: (err) => {
        if (err instanceof HttpErrorResponse && err.status === 409) {
          this.showConflict(documentId, problemCode(err));
          return;
        }
        // A failed poll while reading: keep waiting (the load stopped the poll; start it again).
        if (quiet && this.view().kind === 'reading') {
          this.showReading(documentId);
          return;
        }
        if (err instanceof HttpErrorResponse && err.status === 404) {
          this.view.set({ kind: 'error', message: this.copy.states.documentNotFound });
          return;
        }
        if (err instanceof HttpErrorResponse && err.status === 500) {
          this.view.set({ kind: 'error', message: this.copy.states.corrupt });
          return;
        }
        this.showLoadError(err, this.copy.states.loadFailed);
      },
    });
  }

  private showConflict(
    documentId: number,
    problem: { code?: string; failureCode?: string; invoiceId?: number },
  ): void {
    switch (problem.code as DraftConflictCode | undefined) {
      case 'saved':
        if (problem.invoiceId) {
          this.router.navigate(['/invoices', problem.invoiceId], { replaceUrl: true });
        } else {
          this.view.set({ kind: 'error', message: this.copy.states.savedGone });
        }
        return;
      case 'failed':
        this.view.set({
          kind: 'failed',
          documentId,
          failureCode: (problem.failureCode as ReadFailureCode) ?? 'unreadable',
        });
        return;
      case 'rejected':
        this.view.set({ kind: 'rejected', documentId });
        return;
      default:
        this.showReading(documentId);
    }
  }

  /**
   * "בקריאה": the draft is asked for again when the hub says a document was read, and every few
   * seconds besides (the hub is only open after an upload in this tab).
   */
  private showReading(documentId: number): void {
    if (this.view().kind !== 'reading') this.view.set({ kind: 'reading', documentId });
    this.readingSub?.unsubscribe();
    this.readingSub = merge(this.shell.documentsChanged$, interval(READING_POLL_MS)).subscribe(() =>
      this.load(true),
    );
  }

  private loadSaved(id: number): void {
    this.loadSub = forkJoin({ detail: this.api.invoice(id), ...this.lists() }).subscribe({
      next: ({ detail, suppliers, categories }) => {
        const editor = this.showEditor(
          'saved',
          draftFromDetail(detail),
          null,
          id,
          detail.hasFile ? { invoiceId: id } : null,
          detail.supplierName?.trim() || this.copy.title,
          { suppliers, categories },
        );
        editor.fieldSources.set(detail.fieldSources ?? null);
        this.checkExportedPeriod(detail.invoiceDate);
      },
      error: (err) => {
        if (err instanceof HttpErrorResponse && err.status === 404) {
          this.view.set({ kind: 'error', message: this.copy.states.notFound });
          return;
        }
        this.showLoadError(err, this.copy.states.loadFailed);
      },
    });
  }

  private showEditor(
    kind: EditorKind,
    draft: InvoiceDraft,
    documentId: number | null,
    invoiceId: number | null,
    file: { documentId: number } | { invoiceId: number } | null,
    title: string,
    lists: { suppliers: readonly Supplier[]; categories: readonly Category[] },
  ): InvoiceEditor {
    const editor = new InvoiceEditor(kind, draft, localToday());
    editor.suppliers.set(lists.suppliers);
    editor.categories.set(lists.categories);
    this.api
      .allocationThresholds()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((thresholds) => editor.thresholds.set(thresholds));
    watchDuplicate(editor, this.api, invoiceId, this.injector);
    this.view.set({ kind: 'edit', editor, documentId, invoiceId, file, title });
    return editor;
  }

  /** The note shows when the invoice's date is in a period with an export (G4-05 a). */
  private checkExportedPeriod(date: string): void {
    this.api
      .periods()
      .pipe(
        catchError(() => of([])),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((periods) => {
        this.inExportedPeriod.set(
          periods.some((p) => !!p.exportedAt && date >= p.start && date <= p.end),
        );
      });
  }

  private showLoadError(err: unknown, fallback: string): void {
    this.view.set({ kind: 'error', message: parseHttpError(err, fallback).message });
  }

  private backRoute(): string {
    return this.backTarget().route;
  }

  // ---- Failed read ---------------------------------------------------------------------------

  retry(documentId: number): void {
    if (this.retrying()) return;
    this.retrying.set(true);
    this.banner.set('');
    this.documents
      .retry(documentId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.retrying.set(false);
          this.showReading(documentId);
        },
        error: (err) => {
          this.retrying.set(false);
          if (err instanceof HttpErrorResponse && err.status === 409) {
            this.load();
            this.banner.set(this.copy.errors.stateChanged);
            return;
          }
          this.banner.set(parseHttpError(err, this.copy.errors.retryFailed).message);
        },
      });
  }

  /** "מלא ידנית": an empty form beside the original; it saves through the review's approval. */
  fillByHand(documentId: number): void {
    this.banner.set('');
    this.loadSub?.unsubscribe();
    this.loadSub = forkJoin(this.lists()).subscribe({
      next: ({ suppliers, categories }) => {
        this.showEditor(
          'fill',
          emptyDraft(null),
          documentId,
          null,
          { documentId },
          this.copy.title,
          {
            suppliers,
            categories,
          },
        );
      },
      error: (err) => this.banner.set(parseHttpError(err, this.copy.states.loadFailed).message),
    });
  }

  // ---- Save ----------------------------------------------------------------------------------

  /** "אשר" / "אשר והמשך לבאה" / "שמור", by the mode. */
  submit(): void {
    const view = this.view();
    // A second click can arrive before the disabled button renders (zoneless).
    if (view.kind !== 'edit' || this.saving() || this.deleting()) return;
    const editor = view.editor;

    const errors = validateDraft(editor.draft());
    this.fieldErrors.set(errors);
    if (Object.keys(errors).length) {
      this.banner.set(this.copy.errors.fixFields);
      this.focusField(Object.keys(errors)[0] as DraftField);
      return;
    }
    this.banner.set('');
    this.saving.set(true);

    if (editor.kind === 'draft' || editor.kind === 'fill') {
      this.approve(editor, view.documentId!);
    } else {
      this.save(editor, view.invoiceId);
    }
  }

  private approve(editor: InvoiceEditor, documentId: number): void {
    const before = this.waitingBefore.length ? this.waitingBefore : this.shell.waitingItems();
    this.api
      .approve(toValidatePayload(editor.draft(), documentId))
      .pipe(
        // If the list can't be read again, the one from before stands in: a failed read is not
        // "nothing else waits" (T-8 pp). One approved meanwhile elsewhere then shows as saved.
        switchMap(() => this.api.waiting().pipe(catchError(() => of(before)))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (after) => {
          this.saving.set(false);
          const next = nextToReview(before, after, documentId);
          if (next != null) {
            const left = after.filter((d) => d.status === 'to-review' && d.id !== documentId);
            this.toasts.show({ text: this.copy.approvedMore(left.length) });
            this.sliding.set(true);
            this.leaveTo(['/review', next]);
          } else {
            this.toasts.show({ text: this.copy.lastApproved });
            this.leaveTo([this.backRoute()]);
          }
        },
        error: (err) => this.onSaveError(err),
      });
  }

  private save(editor: InvoiceEditor, invoiceId: number | null): void {
    const request = toSaveRequest(editor.draft());
    const save$: Observable<InvoiceDetailDto> =
      invoiceId == null ? this.api.create(request) : this.api.update(invoiceId, request);
    save$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.toasts.show({ text: this.copy.changesSaved });
        if (invoiceId == null) {
          // Created: the screen becomes the saved invoice.
          this.leaveTo(['/invoices', saved.id], { replaceUrl: true });
          return;
        }
        editor.markSaved(draftFromDetail(saved), saved.fieldSources ?? null);
        this.checkExportedPeriod(saved.invoiceDate);
        // A supplier created with the save joins the list.
        if (!editor.suppliers().some((s) => s.id === saved.supplierId)) {
          this.supplierService.getAll().subscribe((list) => editor.suppliers.set(list));
        }
      },
      error: (err) => this.onSaveError(err),
    });
  }

  private onSaveError(err: unknown): void {
    this.saving.set(false);
    const status = err instanceof HttpErrorResponse ? err.status : 0;
    if (status === 409 || status === 404) {
      // Saved, deleted or retried meanwhile (409), or deleted (404): show what it is now.
      this.load();
      this.banner.set(this.copy.errors.stateChanged);
      return;
    }
    const parsed = parseHttpError(err, this.copy.errors.saveFailed);
    if (status === 400) {
      const errors: Partial<Record<DraftField, string>> = {};
      for (const [key, message] of Object.entries(parsed.fieldErrors)) {
        const field = fieldOfServerKey(key);
        if (field) errors[field] = message;
      }
      const code = problemCode(err).code;
      if (code === 'supplier_not_found') errors.supplier = this.copy.errors.supplierNotFound;
      if (code === 'supplier_name_missing') errors.supplier = this.copy.errors.supplierRequired;
      if (Object.keys(errors).length) {
        this.fieldErrors.set(errors);
        this.banner.set(this.copy.errors.fixFields);
        this.focusField(Object.keys(errors)[0] as DraftField);
        return;
      }
    }
    this.banner.set(parsed.message);
  }

  // ---- Delete --------------------------------------------------------------------------------

  requestDelete(): void {
    if (this.saving() || this.deleting()) return;
    this.confirmDelete.set(true);
  }

  cancelDelete(): void {
    if (!this.deleting()) this.confirmDelete.set(false);
  }

  /** "מחק מסמך": rejects a waiting document, or deletes a saved invoice. */
  delete(): void {
    const view = this.view();
    if (this.deleting()) return;
    const invoiceId = view.kind === 'edit' ? view.invoiceId : null;
    const documentId =
      view.kind === 'edit' || view.kind === 'failed' ? (view.documentId ?? null) : null;
    const delete$ =
      invoiceId != null
        ? this.api.delete(invoiceId)
        : documentId != null
          ? this.documents.reject(documentId)
          : null;
    if (!delete$) return;

    this.deleting.set(true);
    delete$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.deleting.set(false);
        this.confirmDelete.set(false);
        this.toasts.show({ text: this.copy.deleted });
        this.leaveTo([this.backRoute()]);
      },
      error: (err) => {
        this.deleting.set(false);
        this.confirmDelete.set(false);
        const status = err instanceof HttpErrorResponse ? err.status : 0;
        if (status === 409 || status === 404) {
          this.load();
          this.banner.set(this.copy.errors.stateChanged);
          return;
        }
        this.banner.set(parseHttpError(err, this.copy.errors.deleteFailed).message);
      },
    });
  }

  /** The "⋯" of a saved invoice: a menu by the button, a bottom sheet on a phone. */
  openMore(trigger: HTMLElement, menu: Menu): void {
    if (this.device.phone()) this.moreSheetOpen.set(true);
    else menu.toggle(trigger);
  }

  deleteFromSheet(): void {
    this.moreSheetOpen.set(false);
    // After the sheet has closed, so the confirmation returns focus to "⋯" when it closes.
    afterNextRender(() => this.requestDelete(), { injector: this.injector });
  }

  // ---- Warnings and focus --------------------------------------------------------------------

  stepWarning(delta: number): void {
    const count = this.warnings().length;
    if (!count) return;
    this.warningIndex.update((i) => (((Math.min(i, count - 1) + delta) % count) + count) % count);
  }

  /** "עבור לשדה": focus the control behind the warning. */
  goToWarning(warning: InvoiceWarning): void {
    const editor = this.editor();
    if (!editor) return;
    const draft = editor.draft();
    let id: string;
    switch (warning.anchor) {
      case 'supplier':
        id = draft.supplierId == null ? FIELD_IDS.supplierTaxId : FIELD_IDS.supplier;
        break;
      case 'line': {
        const line = draft.lines[(warning.line ?? 1) - 1];
        id = line ? lineFieldId(line.key, 'quantity') : FIELD_IDS.addLine;
        break;
      }
      case 'itemsSum':
        id = warning.focus === 'total' ? FIELD_IDS.total : FIELD_IDS.subtotal;
        break;
      case 'items':
        id = FIELD_IDS.addLine;
        break;
      default:
        id = FIELD_IDS[warning.anchor];
    }
    this.focusById(id);
  }

  private focusField(field: DraftField): void {
    const ids: Record<DraftField, string> = {
      supplier: FIELD_IDS.supplier,
      supplierTaxId: FIELD_IDS.supplierTaxId,
      invoiceNumber: FIELD_IDS.invoiceNumber,
      invoiceDate: FIELD_IDS.invoiceDate,
      documentType: FIELD_IDS.documentType,
      categoryId: FIELD_IDS.categoryId,
      subtotal: FIELD_IDS.subtotal,
      vatAmount: FIELD_IDS.vatAmount,
      total: FIELD_IDS.total,
      allocationNumber: FIELD_IDS.allocationNumber,
      items: FIELD_IDS.addLine,
      currency: FIELD_IDS.currency,
      dueDate: FIELD_IDS.dueDate,
    };
    if (field === 'currency' || field === 'dueDate') this.moreOpen.set(true);
    // A new supplier's name, when no supplier is chosen.
    const id =
      field === 'supplier' && this.editor()?.draft().supplierId == null
        ? FIELD_IDS.supplierName
        : ids[field];
    this.focusById(id);
  }

  /**
   * In a task after this one, so a field that just appeared (an opened section) can take focus: the
   * zoneless scheduler's own task, queued by the signal change, renders first. (afterNextRender
   * would wait forever when nothing changed.)
   */
  private focusById(id: string): void {
    setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'center' });
    });
  }

  onSlideEnd(): void {
    this.sliding.set(false);
  }
}
