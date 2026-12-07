import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { SelectModule } from 'primeng/select';
import { ButtonModule } from 'primeng/button';
import { OCRService } from '../data-access/ocr.service';
import { parseHttpError } from '../data-access/problem-details';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import { ExtractedData, ExtractedItemDto } from '../../invoices/models/invoice.model';
import { Category } from '../../../shared/data-access/categories/category.model';
import { SupplierFormModal } from '../../../shared/components/supplier-form-modal/supplier-form-modal';
import { CategoryFormModal } from '../../../shared/components/category-form-modal/category-form-modal';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';

/** Amount differences up to this are treated as rounding (agorot). */
const AMOUNT_TOLERANCE = 0.05;

const FIELD_LABELS: Record<string, string> = {
  InvoiceNumber: 'מספר חשבונית',
  InvoiceDate: 'תאריך חשבונית',
  Items: 'פריטים',
  Supplier: 'ספק',
};

/** Field errors shown next to their input (all errors are also listed in the summary). */
const INLINE_FIELDS = new Set(['InvoiceNumber', 'InvoiceDate']);

@Component({
  selector: 'app-review',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SelectModule,
    ButtonModule,
    SupplierFormModal,
    CategoryFormModal,
    TopBarComponent,
  ],
  templateUrl: './review.html',
  styleUrl: './review.css',
})
export class Review implements OnInit {
  documentId = 0;
  draft: ExtractedData | null = null;
  suppliers: Supplier[] = [];
  categories: Category[] = [];

  selectedSupplierId: number | null = null;
  showSupplierModal = false;

  showCategoryModal = false;
  categoryModalForItemIndex: number | null = null;

  loading = true;
  isSaving = false;
  /** Set once the invoice is saved (here or earlier): saving again is blocked by the server. */
  isLocked = false;
  errorMessage = '';
  successMessage = '';
  fieldErrors: Record<string, string> = {};

  getFieldError(field: string): string {
    return this.fieldErrors[field] ?? '';
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private ocrService: OCRService,
    private supplierService: SupplierService,
    private categoryService: CategoryService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.documentId = Number(this.route.snapshot.paramMap.get('documentId'));

    forkJoin({
      draft: this.ocrService.getDraft(this.documentId),
      suppliers: this.supplierService.getAll(),
      categories: this.categoryService.getAll(),
    }).subscribe({
      next: ({ draft, suppliers, categories }) => {
        this.draft = { ...draft, items: draft.items ?? [], warnings: draft.warnings ?? [] };
        this.suppliers = suppliers;
        this.categories = categories;
        this.selectedSupplierId = this.matchSupplier(draft, suppliers);
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        const parsed = parseHttpError(err, 'שגיאה בטעינת הנתונים. אנא נסה שוב.');
        this.errorMessage = parsed.message;
        // 409: already saved, failed or still processing; there is no draft to save.
        if (parsed.status === 409) this.isLocked = true;
        this.loading = false;
        this.cdr.detectChanges();
      },
    });
  }

  private matchSupplier(draft: ExtractedData, suppliers: Supplier[]): number | null {
    const supNum = draft.supplierTaxId ? Number(draft.supplierTaxId) : NaN;
    if (!Number.isNaN(supNum)) {
      const byNumber = suppliers.find((s) => s.supNum === supNum);
      if (byNumber) return byNumber.id;
    }
    const name = draft.supplierName?.trim().toLowerCase();
    if (name) {
      const byName = suppliers.find((s) => s.name.trim().toLowerCase() === name);
      if (byName) return byName.id;
    }
    return null;
  }

  lineTotal(item: ExtractedItemDto): number {
    return (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
  }

  /** True when the line amount printed on the invoice differs from unit price × quantity. */
  printedLineDiffers(item: ExtractedItemDto): boolean {
    return item.lineTotal != null && Math.abs(item.lineTotal - this.lineTotal(item)) > AMOUNT_TOLERANCE;
  }

  /** The total that will be saved: Σ unit price × quantity. */
  get itemsTotal(): number {
    return (this.draft?.items ?? []).reduce((sum, item) => sum + this.lineTotal(item), 0);
  }

  /** True when the saved total will match neither the printed subtotal nor the printed total. */
  get itemsTotalDiffers(): boolean {
    const d = this.draft;
    if (!d || (d.subtotal == null && d.total == null)) return false;
    const close = (v: number | null | undefined) =>
      v != null && Math.abs(v - this.itemsTotal) <= AMOUNT_TOLERANCE;
    return !close(d.subtotal) && !close(d.total);
  }

  get currencyCode(): string {
    return this.draft?.currency || 'ILS';
  }

  onSupplierCreated(newSupplier: Supplier): void {
    this.suppliers = [...this.suppliers, newSupplier];
    this.selectedSupplierId = newSupplier.id;

    if (this.draft) {
      this.draft.supplierId = newSupplier.id;
      this.draft.supplierName = newSupplier.name;
      this.draft.supplierTaxId = String(newSupplier.supNum);
    }

    this.showSupplierModal = false;
    this.cdr.detectChanges();
  }

  openCategoryModal(itemIndex: number): void {
    this.categoryModalForItemIndex = itemIndex;
    this.showCategoryModal = true;
  }

  onCategoryCreated(newCategory: Category): void {
    this.categories = [...this.categories, newCategory];

    if (this.categoryModalForItemIndex !== null && this.draft) {
      this.draft.items[this.categoryModalForItemIndex].categoryId = newCategory.id;
    }

    this.showCategoryModal = false;
    this.categoryModalForItemIndex = null;
    this.cdr.detectChanges();
  }

  save(): void {
    if (!this.draft || this.isLocked) return;

    if (!this.selectedSupplierId) {
      this.errorMessage = 'יש לבחור ספק לפני שמירה';
      return;
    }

    if (this.draft.items.some((item) => !item.categoryId)) {
      this.errorMessage = 'יש לבחור קטגוריה לכל הפריטים';
      return;
    }

    const badQuantity = this.draft.items.some(
      (item) => !Number.isInteger(item.quantity) || item.quantity < 1,
    );
    const badPrice = this.draft.items.some(
      (item) => item.unitPrice == null || !Number.isFinite(Number(item.unitPrice)),
    );
    if (badQuantity || badPrice) {
      this.errorMessage = 'בכל פריט יש להזין מחיר ליחידה וכמות שלמה של 1 לפחות';
      return;
    }

    this.errorMessage = '';
    this.successMessage = '';
    this.fieldErrors = {};
    this.isSaving = true;

    // An explicit supplierId takes precedence on the server over the extracted name / tax id.
    this.draft.supplierId = this.selectedSupplierId;

    this.ocrService.validate(this.draft).subscribe({
      next: (result) => {
        this.isSaving = false;
        this.isLocked = true;
        this.successMessage = `החשבונית נשמרה בהצלחה (מספר: ${result.invoiceId})`;
        this.cdr.detectChanges();
        setTimeout(() => this.router.navigate(['/invoices']), 2000);
      },
      error: (err) => {
        const parsed = parseHttpError(err, 'שגיאה בשמירת החשבונית. אנא נסה שוב.');
        this.isSaving = false;
        // 409: already saved (or not ready); saving again cannot succeed.
        if (parsed.status === 409) this.isLocked = true;

        const fields = Object.entries(parsed.fieldErrors);
        this.fieldErrors = Object.fromEntries(fields.filter(([field]) => INLINE_FIELDS.has(field)));
        this.errorMessage = fields.length
          ? fields.map(([field, msg]) => `${FIELD_LABELS[field] ?? field}: ${msg}`).join(' | ')
          : parsed.message;
        this.cdr.detectChanges();
      },
    });
  }

  get extractedSupplierHint(): string {
    if (!this.draft) return '';
    const parts: string[] = [];
    if (this.draft.supplierName) parts.push(this.draft.supplierName);
    if (this.draft.supplierTaxId) parts.push(`ח.פ ${this.draft.supplierTaxId}`);
    return parts.join(' · ');
  }
}
