import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, forkJoin, of } from 'rxjs';
import { SelectModule } from 'primeng/select';
import { InvoiceService } from '../../data-access/invoice.service';
import {
  InvoiceForm,
  InvoiceFormLine,
  emptyInvoiceForm,
  emptyLine,
  invoiceFormFromDetail,
  lineAmount,
  linesTotal,
  toSaveInvoiceRequest,
  validateInvoiceForm,
} from '../../data-access/invoice-form';
import {
  InvoiceDetailDto,
  InvoiceHeaderValue,
} from '../../../../shared/data-access/invoices/invoice.model';
import { InvoiceHeaderFields } from '../../../../shared/components/invoice-header-fields/invoice-header-fields';
import { parseHttpError } from '../../../../core/http/problem-details';
import { SupplierService } from '../../../../shared/data-access/suppliers/supplier.service';
import { Supplier } from '../../../../shared/data-access/suppliers/supplier.model';
import { CategoryService } from '../../../../shared/data-access/categories/category.service';
import { Category } from '../../../../shared/data-access/categories/category.model';
import { SupplierFormModal } from '../../../../shared/components/supplier-form-modal/supplier-form-modal';
import { DocumentViewer } from '../../../../shared/components/document-viewer/document-viewer';
import { TopBarComponent } from '../../../../layout/top-bar/top-bar';
import { Alert } from '../../../../shared/ui/alert/alert';
import { PageState } from '../../../../shared/ui/page-state/page-state';

/** Amount differences up to this are treated as rounding (agorot). */
const AMOUNT_TOLERANCE = 0.05;

const FIELD_LABELS: Record<string, string> = {
  InvoiceNumber: 'מספר חשבונית',
  InvoiceDate: 'תאריך חשבונית',
  DueDate: 'תאריך לתשלום',
  Currency: 'מטבע',
  AllocationNumber: 'מספר הקצאה',
  Items: 'פריטים',
  Supplier: 'ספק',
};

function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Manual entry (/invoices/new) and editing a saved invoice (/invoices/:id). A saved invoice with
 * its original file shows the file beside the form, as on the review screen.
 */
@Component({
  selector: 'app-invoice-form',
  standalone: true,
  imports: [
    CurrencyPipe,
    FormsModule,
    RouterLink,
    SelectModule,
    InvoiceHeaderFields,
    SupplierFormModal,
    DocumentViewer,
    TopBarComponent,
    Alert,
    PageState,
  ],
  templateUrl: './invoice-form.html',
  styleUrl: './invoice-form.css',
})
export class InvoiceFormPage implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private invoiceService = inject(InvoiceService);
  private supplierService = inject(SupplierService);
  private categoryService = inject(CategoryService);

  /** Null for a new invoice. */
  readonly invoiceId = signal<number | null>(null);
  readonly form = signal<InvoiceForm | null>(null);
  readonly suppliers = signal<Supplier[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly hasFile = signal(false);

  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly isSaving = signal(false);
  readonly errorMessage = signal('');
  readonly fieldErrors = signal<Record<string, string>>({});
  readonly showSupplierModal = signal(false);

  private nextKey = 2;

  readonly isEdit = computed(() => this.invoiceId() !== null);
  readonly title = computed(() => (this.isEdit() ? 'עריכת חשבונית' : 'חשבונית חדשה'));
  readonly breadcrumb = computed(() =>
    this.isEdit() ? 'חשבוניות · עריכה' : 'חשבוניות · הזנה ידנית',
  );

  readonly currencyCode = computed(() => (this.form()?.currency || 'ILS').toUpperCase());
  readonly itemsTotal = computed(() => linesTotal(this.form()?.lines ?? []));

  /** The printed amount the lines should add up to (pre-VAT first), if one was entered. */
  readonly printedReference = computed(() => {
    const f = this.form();
    return f?.subtotal ?? f?.total ?? null;
  });

  readonly itemsTotalDiffers = computed(() => {
    const reference = this.printedReference();
    const f = this.form();
    if (reference == null || !f) return false;
    const matches = (value: number | null | undefined) =>
      value != null && Math.abs(value - this.itemsTotal()) <= AMOUNT_TOLERANCE;
    return !matches(f.subtotal) && !matches(f.total);
  });

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('id');
    const id = idParam ? Number(idParam) : null;
    if (idParam && !Number.isInteger(id)) {
      this.loadError.set('החשבונית לא נמצאה.');
      this.loading.set(false);
      return;
    }
    this.invoiceId.set(id);

    const detail$: Observable<InvoiceDetailDto | null> = id
      ? this.invoiceService.getDetail(id)
      : of(null);

    forkJoin({
      detail: detail$,
      suppliers: this.supplierService.getAll(),
      categories: this.categoryService.getAll(),
    }).subscribe({
      next: ({ detail, suppliers, categories }) => {
        this.suppliers.set(suppliers);
        this.categories.set(categories);
        if (detail) {
          const form = invoiceFormFromDetail(detail);
          this.nextKey = form.lines.length + 1;
          this.form.set(form);
          this.hasFile.set(detail.hasFile);
        } else {
          this.form.set(emptyInvoiceForm(localToday()));
        }
        this.loading.set(false);
      },
      error: (err) => {
        const parsed = parseHttpError(err, 'טעינת החשבונית נכשלה. נסה שוב.');
        this.loadError.set(parsed.status === 404 ? 'החשבונית לא נמצאה.' : parsed.message);
        this.loading.set(false);
      },
    });
  }

  // ---- Editing -------------------------------------------------------------------------------

  patch(patch: Partial<InvoiceForm>): void {
    this.form.update((f) => (f ? { ...f, ...patch } : f));
  }

  patchHeader(patch: Partial<InvoiceHeaderValue>): void {
    this.patch(patch);
  }

  updateLine(key: number, patch: Partial<InvoiceFormLine>): void {
    this.form.update((f) =>
      f
        ? { ...f, lines: f.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)) }
        : f,
    );
  }

  addLine(): void {
    this.form.update((f) => (f ? { ...f, lines: [...f.lines, emptyLine(this.nextKey++)] } : f));
  }

  removeLine(key: number): void {
    this.form.update((f) => (f ? { ...f, lines: f.lines.filter((l) => l.key !== key) } : f));
  }

  lineAmount(line: InvoiceFormLine): number {
    return lineAmount(line);
  }

  getFieldError(field: string): string {
    return this.fieldErrors()[field] ?? '';
  }

  // ---- Supplier ------------------------------------------------------------------------------

  onSupplierCreated(supplier: Supplier): void {
    // Also used for a 409 "already exists", so don't list the supplier twice.
    this.suppliers.update((list) =>
      list.some((s) => s.id === supplier.id) ? list : [...list, supplier],
    );
    this.patch({ supplierId: supplier.id });
    this.showSupplierModal.set(false);
    this.fieldErrors.update(({ Supplier, ...rest }) => rest);
  }

  // ---- Save ----------------------------------------------------------------------------------

  save(): void {
    const form = this.form();
    // A second click can arrive before the disabled button re-renders (zoneless).
    if (!form || this.isSaving()) return;

    const problem = validateInvoiceForm(form);
    if (problem) {
      this.errorMessage.set(problem);
      return;
    }

    this.errorMessage.set('');
    this.fieldErrors.set({});
    this.isSaving.set(true);

    const request = toSaveInvoiceRequest(form);
    const id = this.invoiceId();
    const save$ = id
      ? this.invoiceService.update(id, request)
      : this.invoiceService.create(request);

    save$.subscribe({
      next: () => {
        this.isSaving.set(false);
        this.router.navigate(['/invoices']);
      },
      error: (err) => {
        this.isSaving.set(false);
        const parsed = parseHttpError(err, 'שמירת החשבונית נכשלה. נסה שוב.');
        const fields = Object.entries(parsed.fieldErrors);
        this.fieldErrors.set(parsed.fieldErrors);
        this.errorMessage.set(
          parsed.status === 404
            ? 'החשבונית לא נמצאה. ייתכן שנמחקה.'
            : fields.length
              ? fields.map(([field, msg]) => `${FIELD_LABELS[field] ?? field}: ${msg}`).join(' | ')
              : parsed.message,
        );
      },
    });
  }
}
