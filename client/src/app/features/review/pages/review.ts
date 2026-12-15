import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { SelectModule } from 'primeng/select';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { OCRService } from '../data-access/ocr.service';
import { parseHttpError } from '../../../core/http/problem-details';
import { classifyWarnings } from '../data-access/review-warnings';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import { CreateSupplierDto, Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import { Category } from '../../../shared/data-access/categories/category.model';
import { DocumentService } from '../../../shared/data-access/documents/document.service';
import {
  ExtractedData,
  ExtractedItemDto,
} from '../../../shared/data-access/invoices/invoice.model';
import { SupplierFormModal } from '../../../shared/components/supplier-form-modal/supplier-form-modal';
import { CategoryFormModal } from '../../../shared/components/category-form-modal/category-form-modal';
import { DocumentViewer } from '../../../shared/components/document-viewer/document-viewer';
import { InvoiceHeaderFields } from '../../../shared/components/invoice-header-fields/invoice-header-fields';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';
import { Alert } from '../../../shared/ui/alert/alert';
import { PageState } from '../../../shared/ui/page-state/page-state';

/** Amount differences up to this are treated as rounding (agorot). */
const AMOUNT_TOLERANCE = 0.05;

const FIELD_LABELS: Record<string, string> = {
  InvoiceNumber: 'מספר חשבונית',
  InvoiceDate: 'תאריך חשבונית',
  Items: 'פריטים',
  Supplier: 'ספק',
};

/** An editable line. `key` keeps the row identity stable while lines are added and removed. */
interface ReviewItem extends ExtractedItemDto {
  key: number;
}

type DraftMeta = Omit<ExtractedData, 'items'>;

/**
 * The category every line has, or null when a line has none or the lines differ. The invoice's
 * category is prefilled with it, so the invoice counts under it in the category breakdown, which
 * uses the invoice's category only (D-5).
 */
export function sharedLineCategory(items: Pick<ExtractedItemDto, 'categoryId'>[]): number | null {
  const first = items[0]?.categoryId ?? null;
  return first != null && items.every((item) => item.categoryId === first) ? first : null;
}

@Component({
  selector: 'app-review',
  standalone: true,
  imports: [
    CurrencyPipe,
    FormsModule,
    SelectModule,
    ConfirmDialog,
    SupplierFormModal,
    CategoryFormModal,
    DocumentViewer,
    InvoiceHeaderFields,
    TopBarComponent,
    Alert,
    PageState,
  ],
  templateUrl: './review.html',
  styleUrl: './review.css',
})
export class Review implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private ocrService = inject(OCRService);
  private supplierService = inject(SupplierService);
  private categoryService = inject(CategoryService);
  private documentService = inject(DocumentService);

  readonly documentId = signal(0);
  readonly draft = signal<DraftMeta | null>(null);
  readonly items = signal<ReviewItem[]>([]);
  readonly suppliers = signal<Supplier[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly selectedSupplierId = signal<number | null>(null);

  readonly loading = signal(true);
  readonly isSaving = signal(false);
  /** Set once the invoice is saved or the document rejected (here or earlier). */
  readonly isLocked = signal(false);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');
  readonly fieldErrors = signal<Record<string, string>>({});

  readonly showSupplierModal = signal(false);
  /** True when the supplier modal was opened by "save": saving continues once it's created. */
  private saveAfterSupplier = false;

  readonly showCategoryModal = signal(false);
  private categoryModalForKey: number | null = null;

  readonly showRejectConfirm = signal(false);
  readonly isRejecting = signal(false);

  private nextKey = 1;

  /**
   * True while the invoice's category is a prefill from the lines, so it follows them as they
   * change. False once the user sets or clears it, or when the server already filled it: those
   * are never replaced.
   */
  private categoryFollowsLines = false;

  /**
   * True while the invoice's category came from a supplier: the server's (the matched supplier's
   * default) or one applied on a supplier change. False once the user sets or clears it. A
   * supplier created from the modal replaces only such a category, never the user's own.
   */
  private categoryFromSupplier = false;

  // ---- Derived state ---------------------------------------------------------------------------

  readonly currencyCode = computed(() => this.draft()?.currency || 'ILS');

  /** The total that will be saved: Σ unit price × quantity. */
  readonly itemsTotal = computed(() =>
    this.items().reduce((sum, item) => sum + this.lineTotal(item), 0),
  );

  readonly matchesSubtotal = computed(() =>
    this.isClose(this.draft()?.subtotal, this.itemsTotal()),
  );
  readonly matchesTotal = computed(() => this.isClose(this.draft()?.total, this.itemsTotal()));

  /** True when the saved total will match neither the printed subtotal nor the printed total. */
  readonly itemsTotalDiffers = computed(() => {
    const d = this.draft();
    if (!d || (d.subtotal == null && d.total == null)) return false;
    return !this.matchesSubtotal() && !this.matchesTotal();
  });

  /** Signed difference against the printed amount the lines should add up to (pre-VAT first). */
  readonly totalDifference = computed(() => {
    const d = this.draft();
    const reference = d?.subtotal ?? d?.total;
    return reference == null ? 0 : this.itemsTotal() - reference;
  });

  readonly totalDifferenceAbs = computed(() => Math.abs(this.totalDifference()));

  readonly totalReferenceLabel = computed(() =>
    this.draft()?.subtotal != null ? 'הסכום לפני מע״מ' : 'סה״כ החשבונית',
  );

  /** Server warnings grouped by the field they belong to. */
  readonly warnings = computed(() => classifyWarnings(this.draft()?.warnings ?? []));

  readonly mismatchedLineCount = computed(
    () => this.items().filter((item) => this.printedLineDiffers(item)).length,
  );

  /** Everything worth a look, counted live so fixed amounts drop out of the summary. */
  readonly issueCount = computed(() => {
    const w = this.warnings();
    return (
      w.date.length +
      w.supplier.length +
      w.items.length +
      w.totals.length +
      w.other.length +
      this.mismatchedLineCount() +
      (this.itemsTotalDiffers() ? 1 : 0)
    );
  });

  readonly extractedSupplierHint = computed(() => {
    const d = this.draft();
    if (!d) return '';
    const parts: string[] = [];
    if (d.supplierName) parts.push(d.supplierName);
    if (d.supplierTaxId) parts.push(`ח.פ ${d.supplierTaxId}`);
    return parts.join(' · ');
  });

  /** The document names a supplier that isn't in the user's list yet. */
  readonly supplierNeedsCreating = computed(
    () => !this.selectedSupplierId() && !!this.extractedSupplierHint(),
  );

  /** Pre-fill for "new supplier": the details extracted from the document. */
  readonly supplierPrefill = computed<Partial<CreateSupplierDto> | null>(() => {
    const d = this.draft();
    if (!d) return null;
    // Kept as a string: a tax id may start with 0.
    const digits = (d.supplierTaxId ?? '').replace(/\D/g, '');
    return {
      name: d.supplierName?.trim() || undefined,
      taxId: digits || undefined,
    };
  });

  readonly canSave = computed(
    () => !!this.draft() && !this.isSaving() && !this.isLocked() && this.items().length > 0,
  );

  // ---- Load ------------------------------------------------------------------------------------

  ngOnInit(): void {
    this.documentId.set(Number(this.route.snapshot.paramMap.get('documentId')));

    forkJoin({
      draft: this.ocrService.getDraft(this.documentId()),
      suppliers: this.supplierService.getAll(),
      categories: this.categoryService.getAll(),
    }).subscribe({
      next: ({ draft, suppliers, categories }) => {
        const { items, ...meta } = draft;
        this.draft.set({ ...meta, warnings: draft.warnings ?? [] });
        this.items.set((items ?? []).map((item) => ({ ...item, key: this.nextKey++ })));
        this.categoryFollowsLines = meta.categoryId == null;
        this.categoryFromSupplier = meta.categoryId != null;
        this.prefillCategoryFromLines();
        this.suppliers.set(suppliers);
        this.categories.set(categories);
        // The server pre-matches an existing supplier by tax id, then by name.
        const matched = suppliers.some((s) => s.id === draft.supplierId) ? draft.supplierId! : null;
        this.selectedSupplierId.set(matched);
        this.loading.set(false);
      },
      error: (err) => {
        const parsed = parseHttpError(err, 'שגיאה בטעינת הנתונים. אנא נסה שוב.');
        this.errorMessage.set(parsed.message);
        // 409: already saved, rejected, failed or still processing; there is no draft to save.
        if (parsed.status === 409) this.isLocked.set(true);
        this.loading.set(false);
      },
    });
  }

  // ---- Editing ---------------------------------------------------------------------------------

  patchDraft(patch: Partial<DraftMeta>): void {
    // The user chose (or cleared) the invoice's category: stop prefilling it from the lines,
    // and keep it when a supplier is created from the modal.
    if ('categoryId' in patch) {
      this.categoryFollowsLines = false;
      this.categoryFromSupplier = false;
    }
    this.draft.update((d) => (d ? { ...d, ...patch } : d));
  }

  updateItem(key: number, patch: Partial<ExtractedItemDto>): void {
    this.items.update((items) =>
      items.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
    if ('categoryId' in patch) this.prefillCategoryFromLines();
  }

  addItem(): void {
    this.items.update((items) => [
      ...items,
      {
        key: this.nextKey++,
        name: '',
        unitPrice: 0,
        quantity: 1,
        lineTotal: null,
        categoryId: null,
      },
    ]);
    this.prefillCategoryFromLines();
  }

  removeItem(key: number): void {
    this.items.update((items) => items.filter((item) => item.key !== key));
    this.prefillCategoryFromLines();
  }

  /** While the invoice's category is a prefill: the lines' shared category, else none (D-5). */
  private prefillCategoryFromLines(): void {
    if (!this.categoryFollowsLines) return;
    const categoryId = sharedLineCategory(this.items());
    this.draft.update((d) => (d && d.categoryId !== categoryId ? { ...d, categoryId } : d));
  }

  lineTotal(item: ExtractedItemDto): number {
    return (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
  }

  /** True when the line amount printed on the invoice differs from unit price × quantity. */
  printedLineDiffers(item: ExtractedItemDto): boolean {
    return (
      item.lineTotal != null && Math.abs(item.lineTotal - this.lineTotal(item)) > AMOUNT_TOLERANCE
    );
  }

  getFieldError(field: string): string {
    return this.fieldErrors()[field] ?? '';
  }

  /**
   * The user picks a supplier in the list. The invoice's category becomes that supplier's
   * default, or empty when it has none (D-10): this is the one case where a category the server
   * filled (the matched supplier's default) is replaced. With no category, the lines' shared
   * category is prefilled again (D-5). Clearing the supplier keeps the category.
   */
  selectSupplier(supplierId: number | null): void {
    const previous = this.selectedSupplierId();
    this.selectedSupplierId.set(supplierId);
    if (supplierId == null || supplierId === previous) return;

    const supplier = this.suppliers().find((s) => s.id === supplierId);
    this.applySupplierCategory(supplier?.defaultCategoryId ?? null);
  }

  /**
   * Sets the invoice's category to a supplier's default, or empties it when there is none; then
   * the lines' shared category is prefilled again (D-5).
   */
  private applySupplierCategory(categoryId: number | null): void {
    this.draft.update((d) => (d ? { ...d, categoryId } : d));
    this.categoryFromSupplier = categoryId != null;
    this.categoryFollowsLines = categoryId == null;
    this.prefillCategoryFromLines();
  }

  // ---- Supplier / category modals --------------------------------------------------------------

  openSupplierModal(): void {
    this.saveAfterSupplier = false;
    this.showSupplierModal.set(true);
  }

  closeSupplierModal(): void {
    this.saveAfterSupplier = false;
    this.showSupplierModal.set(false);
  }

  onSupplierCreated(newSupplier: Supplier): void {
    // Also used for a 409 "already exists" from the modal, so don't list the supplier twice.
    this.suppliers.update((list) =>
      list.some((s) => s.id === newSupplier.id) ? list : [...list, newSupplier],
    );
    this.selectedSupplierId.set(newSupplier.id);
    // A category from the previous supplier doesn't belong to this one (D-10); a category the
    // user picked is kept, also when saving continues below (spec §5.3: the new supplier's
    // first category is the user's choice).
    if (this.categoryFromSupplier) {
      this.applySupplierCategory(newSupplier.defaultCategoryId ?? null);
    }
    this.showSupplierModal.set(false);
    this.errorMessage.set('');
    this.fieldErrors.update(({ Supplier, ...rest }) => rest);

    if (this.saveAfterSupplier) {
      this.saveAfterSupplier = false;
      this.save();
    }
  }

  openCategoryModal(itemKey: number): void {
    this.categoryModalForKey = itemKey;
    this.showCategoryModal.set(true);
  }

  closeCategoryModal(): void {
    this.categoryModalForKey = null;
    this.showCategoryModal.set(false);
  }

  onCategoryCreated(newCategory: Category): void {
    this.categories.update((list) => [...list, newCategory]);
    if (this.categoryModalForKey !== null) {
      this.updateItem(this.categoryModalForKey, { categoryId: newCategory.id });
    }
    this.closeCategoryModal();
  }

  // ---- Save / reject ---------------------------------------------------------------------------

  save(): void {
    const draft = this.draft();
    if (!draft || this.isLocked() || this.isSaving()) return;

    const items = this.items();
    const itemError = this.validateItems(items);
    if (itemError) {
      this.errorMessage.set(itemError);
      return;
    }

    // A first-time user has no suppliers yet: lead them to create the extracted one
    // (pre-filled) instead of letting the server reject the save.
    const supplierId = this.selectedSupplierId();
    if (!supplierId) {
      if (this.supplierNeedsCreating()) {
        this.errorMessage.set('');
        this.saveAfterSupplier = true;
        this.showSupplierModal.set(true);
      } else {
        this.errorMessage.set('יש לבחור ספק לפני שמירה, או ליצור ספק חדש.');
      }
      return;
    }

    this.errorMessage.set('');
    this.successMessage.set('');
    this.fieldErrors.set({});
    this.isSaving.set(true);

    // An explicit supplierId takes precedence on the server over the extracted name / tax id.
    const payload: ExtractedData = {
      ...draft,
      supplierId,
      items: items.map(({ key, ...item }) => ({ ...item, name: item.name.trim() })),
    };

    this.ocrService.validate(payload).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.isLocked.set(true);
        this.successMessage.set('החשבונית נשמרה בהצלחה. עוברים לרשימת החשבוניות…');
        setTimeout(() => this.router.navigate(['/invoices']), 1500);
      },
      error: (err) => {
        const parsed = parseHttpError(err, 'שגיאה בשמירת החשבונית. אנא נסה שוב.');
        this.isSaving.set(false);
        // 409: already saved (or not ready); saving again cannot succeed.
        if (parsed.status === 409) this.isLocked.set(true);

        const fields = Object.entries(parsed.fieldErrors);
        this.fieldErrors.set(parsed.fieldErrors);
        this.errorMessage.set(
          fields.length
            ? fields.map(([field, msg]) => `${FIELD_LABELS[field] ?? field}: ${msg}`).join(' | ')
            : parsed.message,
        );
      },
    });
  }

  private validateItems(items: ReviewItem[]): string | null {
    if (items.length === 0) return 'יש לכלול לפחות פריט אחד.';
    if (items.some((item) => !item.name?.trim())) return 'יש להזין שם לכל פריט.';
    // Quantities are decimal (2.5 litres, 0.75 kg); they only have to be positive.
    const badQuantity = items.some(
      (item) => !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0,
    );
    const badPrice = items.some(
      (item) => item.unitPrice == null || !Number.isFinite(Number(item.unitPrice)),
    );
    if (badQuantity || badPrice) return 'בכל פריט יש להזין מחיר ליחידה וכמות גדולה מ-0.';
    // A line without a category uses the invoice's default category, if one is chosen.
    if (!this.draft()?.categoryId && items.some((item) => !item.categoryId)) {
      return 'יש לבחור קטגוריה לכל הפריטים, או קטגוריית ברירת מחדל בפרטי המסמך.';
    }
    return null;
  }

  requestReject(): void {
    if (this.isLocked() || this.isSaving()) return;
    this.showRejectConfirm.set(true);
  }

  cancelReject(): void {
    if (this.isRejecting()) return;
    this.showRejectConfirm.set(false);
  }

  confirmReject(): void {
    if (this.isRejecting()) return;
    this.isRejecting.set(true);

    this.documentService.reject(this.documentId()).subscribe({
      next: () => {
        this.isRejecting.set(false);
        this.showRejectConfirm.set(false);
        this.isLocked.set(true);
        this.router.navigate(['/upload']);
      },
      error: (err) => {
        this.isRejecting.set(false);
        this.showRejectConfirm.set(false);
        const parsed = parseHttpError(err, 'דחיית המסמך נכשלה. נסה שוב.');
        if (parsed.status === 409) this.isLocked.set(true);
        this.errorMessage.set(parsed.message);
      },
    });
  }

  private isClose(value: number | null | undefined, amount: number): boolean {
    return value != null && Math.abs(value - amount) <= AMOUNT_TOLERANCE;
  }
}
