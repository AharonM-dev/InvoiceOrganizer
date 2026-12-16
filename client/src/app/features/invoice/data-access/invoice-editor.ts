import { computed, signal } from '@angular/core';
import {
  AllocationThreshold,
  FieldSource,
  FieldSources,
} from '../../../shared/data-access/invoices/invoice.model';
import { Category } from '../../../shared/data-access/categories/category.model';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { describeChecks } from './check-messages';
import { FieldMarks, marksAgainstDraft, marksFromSources } from './field-marks';
import { runChecks } from './invoice-checks';
import {
  DraftLine,
  InvoiceDraft,
  emptyLine,
  linesTotal,
  roundAgorot,
  sameInvoice,
} from './invoice-draft';

/**
 * What is on the screen:
 * - `draft`: a document's draft, under review ("לבדיקה");
 * - `fill`: a document whose read failed, filled by hand ("מלא ידנית"), also approved;
 * - `new`: manual entry with no file (`/invoices/new`), nothing created until the first save;
 * - `saved`: an approved invoice ("שמורה").
 */
export type EditorKind = 'draft' | 'fill' | 'new' | 'saved';

/** What the duplicate check asks (D-30, A1): a supplier from the list and a number, trimmed. */
export interface DuplicateQuery {
  supplierId: number;
  invoiceNumber: string;
}

export const sameDuplicateQuery = (a: DuplicateQuery | null, b: DuplicateQuery | null): boolean =>
  a?.supplierId === b?.supplierId && a?.invoiceNumber === b?.invoiceNumber;

/**
 * The category every line has, or null when a line has none or the lines differ. The invoice's
 * category is prefilled with it, so the invoice counts under it in the category breakdown, which
 * uses the invoice's category only (D-5).
 */
export function sharedLineCategory(lines: readonly Pick<DraftLine, 'categoryId'>[]): number | null {
  const first = lines[0]?.categoryId ?? null;
  return first != null && lines.every((line) => line.categoryId === first) ? first : null;
}

/**
 * The state of the invoice screen's form, and the rules that run as the user edits: the category
 * prefill (D-5, D-10), the live checks (spec §5.2a) and the marks (S-02). Plain signals with no
 * injection, so the rules are unit-tested without rendering. One editor per loaded invoice.
 */
export class InvoiceEditor {
  readonly draft;
  /** What a save would compare with: the loaded invoice, then the last saved one. */
  private readonly baseline;

  readonly suppliers = signal<readonly Supplier[]>([]);
  readonly categories = signal<readonly Category[]>([]);
  /** The allocation-number schedule; null until read (and if it can't be): no allocation check. */
  readonly thresholds = signal<readonly AllocationThreshold[] | null>(null);
  /** "שמורה": the marks the server worked out; null for an invoice entered by hand. */
  readonly fieldSources = signal<FieldSources | null>(null);
  /**
   * The server's last answer to the duplicate check (`watchDuplicate`), with the question it
   * answered: it counts only while the supplier and number still ask the same.
   */
  readonly duplicate = signal<{ query: DuplicateQuery; invoiceId: number } | null>(null);

  private nextKey: number;

  /**
   * True while the invoice's category is a prefill from the lines, so it follows them. False once
   * the user sets or clears it, or when it arrived filled: those are never replaced by the lines.
   */
  private categoryFollowsLines: boolean;

  /**
   * True while the invoice's category came from a supplier: the matched supplier's default, as
   * the draft arrives, or one applied on a supplier change. A new supplier has no default, so
   * such a category goes when the user switches to a new one (D-10).
   */
  private categoryFromSupplier: boolean;

  constructor(
    readonly kind: EditorKind,
    /** The invoice as loaded: the draft as read, the saved invoice, or an empty one. */
    readonly loaded: InvoiceDraft,
    /** "YYYY-MM-DD", the local date, for the date checks. */
    private readonly today: string,
  ) {
    this.draft = signal<InvoiceDraft>(loaded);
    this.baseline = signal<InvoiceDraft>(loaded);
    this.nextKey = Math.max(0, ...loaded.lines.map((line) => line.key)) + 1;
    const reviewing = kind !== 'saved';
    this.categoryFollowsLines = reviewing && loaded.categoryId == null;
    this.categoryFromSupplier = kind === 'draft' && loaded.categoryId != null;
    this.prefillCategoryFromLines();
    // The prefill on load is part of the invoice as loaded, not a change.
    this.baseline.set(this.draft());
  }

  // ---- Derived -------------------------------------------------------------------------------

  readonly currency = computed(() => (this.draft().currency || 'ILS').toUpperCase());

  /** "סכום הפריטים": Σ unit price × quantity. */
  readonly itemsTotal = computed(() => linesTotal(this.draft().lines));

  /** The printed pre-VAT amount "סכום הפריטים" is set against: the subtotal, else total − VAT. */
  readonly printedPreVat = computed(() => {
    const { subtotal, vatAmount, total } = this.draft();
    if (subtotal != null) return subtotal;
    if (total != null && vatAmount != null) return roundAgorot(total - vatAmount);
    return null;
  });

  /** Typed by hand: the allocation number is "לא הוזן", never "לא נמצא בחשבונית" (spec §5.2a). */
  readonly manual = computed(
    () =>
      this.kind === 'new' ||
      this.kind === 'fill' ||
      (this.kind === 'saved' && !this.fieldSources()),
  );

  /**
   * What the duplicate check asks: null with no supplier from the list (a new one has no invoices)
   * or no number, which never match.
   */
  readonly duplicateQuery = computed<DuplicateQuery | null>(
    () => {
      const { supplierId, invoiceNumber } = this.draft();
      const number = invoiceNumber.trim();
      return supplierId != null && number ? { supplierId, invoiceNumber: number } : null;
    },
    { equal: sameDuplicateQuery },
  );

  /**
   * The checks the server would run (spec §5.2a), then the duplicate check, which only the server
   * can answer: kept while its answer is for the supplier and number on screen, so an edit clears
   * it at once.
   */
  readonly checks = computed(() => {
    const duplicate = this.duplicate();
    const found =
      duplicate && sameDuplicateQuery(duplicate.query, this.duplicateQuery())
        ? [{ code: 'duplicate-invoice' as const, invoiceId: duplicate.invoiceId }]
        : [];
    return [...this.pureChecks(), ...found];
  });

  private readonly pureChecks = computed(() => {
    const d = this.draft();
    return runChecks(
      {
        lines: d.lines,
        subtotal: d.subtotal,
        vatAmount: d.vatAmount,
        total: d.total,
        // Only a new supplier's ח.פ. is saved (and checked); a chosen one's is on file already.
        supplierTaxId: d.supplierId === null ? d.supplierTaxId || null : null,
        invoiceDate: d.invoiceDate,
        documentType: d.documentType,
        allocationNumber: d.allocationNumber,
        currency: d.currency,
      },
      {
        today: this.today,
        thresholds: this.thresholds(),
        reportNoLines: this.kind === 'draft',
        manual: this.manual(),
      },
    );
  });

  readonly warnings = computed(() =>
    describeChecks(this.checks(), { currency: this.currency(), manual: this.manual() }),
  );

  readonly marks = computed<FieldMarks>(() => {
    if (this.kind === 'draft')
      return marksAgainstDraft(this.draft(), this.loaded, this.suppliers());
    if (this.kind === 'saved') return marksFromSources(this.fieldSources());
    return {};
  });

  /** The mark word for a field, or null for none. */
  mark(field: keyof FieldSources): FieldSource | null {
    const source = this.marks()[field];
    return source === 'document' || source === 'edited' ? source : null;
  }

  /** Something would be saved differently from the baseline ("שמור" shows only then). */
  readonly changed = computed(() => !sameInvoice(this.draft(), this.baseline()));

  /** No supplier from the list, but a name: the server creates it with the approval (Q-09). */
  readonly newSupplier = computed(() => {
    const d = this.draft();
    return d.supplierId == null && !!d.supplierName.trim();
  });

  // ---- Editing -------------------------------------------------------------------------------

  /** Any field but the lines and the supplier choice. */
  patch(patch: Partial<Omit<InvoiceDraft, 'lines' | 'supplierId'>>): void {
    // The user chose (or cleared) the category: it no longer follows the lines or a supplier.
    if ('categoryId' in patch) {
      this.categoryFollowsLines = false;
      this.categoryFromSupplier = false;
    }
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  updateLine(key: number, patch: Partial<Omit<DraftLine, 'key'>>): void {
    this.draft.update((d) => ({
      ...d,
      lines: d.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    }));
    if ('categoryId' in patch) this.prefillCategoryFromLines();
  }

  /** Adds an empty line and returns its key. */
  addLine(): number {
    const key = this.nextKey++;
    this.draft.update((d) => ({ ...d, lines: [...d.lines, emptyLine(key)] }));
    this.prefillCategoryFromLines();
    return key;
  }

  removeLine(key: number): void {
    this.draft.update((d) => ({ ...d, lines: d.lines.filter((line) => line.key !== key) }));
    this.prefillCategoryFromLines();
  }

  /**
   * A supplier from the list, or null for a new one (typed below the list). Picking one sets the
   * invoice's category to its default, or empties it when it has none (D-10): the one case where a
   * category the server filled, or the user chose, is replaced. With no category, the lines'
   * shared one is prefilled again (D-5). Switching to a new supplier empties only a category that
   * came from the previous supplier: a new supplier has no default.
   */
  selectSupplier(supplierId: number | null): void {
    const previous = this.draft().supplierId;
    if (supplierId === previous) return;
    this.draft.update((d) => ({ ...d, supplierId }));

    if (supplierId == null) {
      if (this.categoryFromSupplier) this.applySupplierCategory(null);
      return;
    }
    const supplier = this.suppliers().find((s) => s.id === supplierId);
    this.applySupplierCategory(supplier?.defaultCategoryId ?? null);
  }

  /** After a save: the saved invoice is the new baseline ("שמור" hides). */
  markSaved(saved: InvoiceDraft, sources: FieldSources | null): void {
    this.draft.set(saved);
    this.baseline.set(saved);
    this.fieldSources.set(sources);
    this.nextKey = Math.max(this.nextKey, ...saved.lines.map((line) => line.key + 1));
  }

  private applySupplierCategory(categoryId: number | null): void {
    this.draft.update((d) => ({ ...d, categoryId }));
    this.categoryFromSupplier = categoryId != null;
    this.categoryFollowsLines = categoryId == null;
    this.prefillCategoryFromLines();
  }

  /** While the invoice's category is a prefill: the lines' shared category, else none (D-5). */
  private prefillCategoryFromLines(): void {
    if (!this.categoryFollowsLines) return;
    const categoryId = sharedLineCategory(this.draft().lines);
    this.draft.update((d) => (d.categoryId !== categoryId ? { ...d, categoryId } : d));
  }
}
