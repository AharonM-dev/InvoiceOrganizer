import {
  Component,
  inject,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  signal,
} from '@angular/core';
import { CommonModule, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CreateSupplierDto, Supplier } from '../../data-access/suppliers/supplier.model';
import { Category } from '../../data-access/categories/category.model';
import { COPY } from '../../../core/copy/he';
import { WfDialog } from '../../ui/dialog/wf-dialog';
import { BottomSheet } from '../../ui/bottom-sheet/bottom-sheet';
import { Device } from '../../../layout/shell/device';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';

@Component({
  selector: 'app-supplier-form-modal',
  standalone: true,
  imports: [CommonModule, NgTemplateOutlet, ReactiveFormsModule, WfDialog, BottomSheet],
  templateUrl: './supplier-form-modal.html',
  styleUrl: './supplier-form-modal.css',
})
export class SupplierFormModal implements OnChanges {
  @Input() visible = false;
  /**
   * Optional values to pre-fill when the modal opens (e.g. the supplier details extracted from an
   * invoice on the review screen). Without it the form opens empty, as in settings.
   */
  @Input() initialValues: Partial<CreateSupplierDto> | null = null;
  /** Edit this supplier (PUT) instead of creating one. */
  @Input() supplier: Supplier | null = null;
  /** The user's categories, for the supplier's default category. Without them the field is hidden. */
  @Input() categories: Category[] = [];
  /**
   * On a phone, show as a bottom sheet instead of a centred dialog (settings, B3 §7). Off by
   * default: review and the invoice form keep the dialog at every width.
   */
  @Input() sheetOnPhone = false;

  private readonly device = inject(Device);
  @Output() saved = new EventEmitter<Supplier>();
  @Output() cancelled = new EventEmitter<void>();
  /**
   * Optional: emitted with the user's existing supplier when the tax id already exists (409).
   * A parent that listens (the review screen) can select it; without a listener (settings)
   * the modal just shows the server's message.
   */
  @Output() existing = new EventEmitter<Supplier>();

  protected readonly copy = COPY.supplierForm;
  protected readonly common = COPY.common;
  /** D-25: "סגור". `common.close` still says "סגירה" until the T-8 batch changes it. */
  protected readonly closeLabel = COPY.common.dismiss;

  form: FormGroup;
  // Signals: set from HTTP callbacks, which don't trigger change detection in a zoneless app.
  readonly isSaving = signal(false);
  readonly errorMessage = signal('');

  constructor(
    private fb: FormBuilder,
    private supplierService: SupplierService,
  ) {
    this.form = this.fb.group({
      name: ['', [Validators.required, Validators.minLength(2)]],
      // ח.פ / ע.מ: up to 9 digits, kept as text so leading zeros survive (the server pads to 9).
      taxId: ['', [Validators.required, Validators.pattern(/^\d{1,9}$/)]],
      defaultCategoryId: [null as number | null],
      contactEmail: ['', [Validators.email]],
      phoneNumber: [''],
      address: [''],
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Reset the form every time the modal opens again.
    if (changes['visible']?.currentValue === true) {
      this.form.reset();
      this.errorMessage.set('');
      this.isSaving.set(false);
      this.applyInitialValues();
    } else if (changes['initialValues'] && this.visible) {
      this.applyInitialValues();
    }
  }

  /** Whether the form shows as a bottom sheet now. */
  get sheet(): boolean {
    return this.sheetOnPhone && this.device.phone();
  }

  get isEdit(): boolean {
    return this.supplier !== null;
  }

  get title(): string {
    return this.isEdit ? this.copy.editTitle : this.copy.addTitle;
  }

  private applyInitialValues(): void {
    const initial: Partial<CreateSupplierDto> | null = this.supplier ?? this.initialValues;
    if (!initial) return;
    this.form.patchValue({
      name: initial.name ?? '',
      taxId: initial.taxId ?? '',
      defaultCategoryId: initial.defaultCategoryId ?? null,
      contactEmail: initial.contactEmail ?? '',
      phoneNumber: initial.phoneNumber ?? '',
      address: initial.address ?? '',
    });
    // Show problems with pre-filled values (e.g. a tax id with letters) right away.
    for (const control of Object.values(this.form.controls)) {
      if (control.value) control.markAsTouched();
    }
  }

  save(): void {
    // A second click can arrive before the disabled button re-renders (zoneless change detection).
    if (this.isSaving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set('');

    const raw = this.form.value;
    const dto: CreateSupplierDto = {
      name: raw.name.trim(),
      taxId: String(raw.taxId).trim(),
      // The field is gone (G2-08), but the column stays until R8.2: an edit sends the stored
      // value back unchanged, a new supplier has none.
      dealerType: this.supplier ? (this.supplier.dealerType ?? null) : null,
      defaultCategoryId: raw.defaultCategoryId ?? null,
      contactEmail: raw.contactEmail?.trim() || undefined,
      phoneNumber: raw.phoneNumber?.trim() || undefined,
      address: raw.address?.trim() || undefined,
    };

    const request$ = this.supplier
      ? this.supplierService.update(this.supplier.id, dto)
      : this.supplierService.create(dto);

    request$.subscribe({
      next: (supplier) => {
        this.isSaving.set(false);
        this.saved.emit(supplier);
      },
      error: (err: unknown) => {
        this.isSaving.set(false);
        if (err instanceof HttpErrorResponse && err.status === 409) {
          const existing: Supplier | undefined = err.error?.existingSupplier;
          // Only a new supplier can be swapped for the existing one; an edit shows the message.
          if (existing && !this.isEdit && this.existing.observed) {
            this.existing.emit(existing);
            return;
          }
          this.errorMessage.set(err.error?.detail || this.copy.duplicate);
          return;
        }
        this.errorMessage.set(this.copy.saveFailed);
      },
    });
  }

  cancel(): void {
    if (this.isSaving()) return;
    this.cancelled.emit();
  }

  get nameControl() {
    return this.form.get('name');
  }
  get taxIdControl() {
    return this.form.get('taxId');
  }
  get emailControl() {
    return this.form.get('contactEmail');
  }
}
