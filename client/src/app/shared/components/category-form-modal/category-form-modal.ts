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
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { COPY } from '../../../core/copy/he';
import { WfDialog } from '../../ui/dialog/wf-dialog';
import { BottomSheet } from '../../ui/bottom-sheet/bottom-sheet';
import { Device } from '../../../layout/shell/device';
import { Category, CreateCategoryDto } from '../../data-access/categories/category.model';
import { CategoryService } from '../../data-access/categories/category.service';
import { Observable, map } from 'rxjs';

@Component({
  selector: 'app-category-form-modal',
  standalone: true,
  imports: [CommonModule, NgTemplateOutlet, ReactiveFormsModule, WfDialog, BottomSheet],
  templateUrl: './category-form-modal.html',
  styleUrl: './category-form-modal.css',
})
export class CategoryFormModal implements OnChanges {
  @Input() visible = false;
  /** Rename this category (PUT) instead of adding one. */
  @Input() category: Category | null = null;
  /**
   * On a phone, show as a bottom sheet instead of a centred dialog (settings, B3 §7). Off by
   * default: review and the invoice form keep the dialog at every width.
   */
  @Input() sheetOnPhone = false;

  private readonly device = inject(Device);
  @Output() saved = new EventEmitter<Category>();
  @Output() cancelled = new EventEmitter<void>();

  protected readonly copy = COPY.categoryForm;
  protected readonly common = COPY.common;
  /** D-25: "סגור". `common.close` still says "סגירה" until the T-8 batch changes it. */
  protected readonly closeLabel = COPY.common.dismiss;

  form: FormGroup;
  // Signals: set from HTTP callbacks, which don't trigger change detection in a zoneless app.
  readonly isSaving = signal(false);
  readonly errorMessage = signal('');

  constructor(
    private fb: FormBuilder,
    private categoryService: CategoryService,
  ) {
    this.form = this.fb.group({
      name: ['', [Validators.required, Validators.minLength(2)]],
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible']?.currentValue === true) {
      this.form.reset();
      this.errorMessage.set('');
      this.isSaving.set(false);
      if (this.category) this.form.patchValue({ name: this.category.name });
    }
  }

  /** Whether the form shows as a bottom sheet now. */
  get sheet(): boolean {
    return this.sheetOnPhone && this.device.phone();
  }

  get isEdit(): boolean {
    return this.category !== null;
  }

  get title(): string {
    return this.isEdit ? this.copy.editTitle : this.copy.title;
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

    const dto: CreateCategoryDto = { name: this.form.value.name.trim() };

    const editing = this.category;
    // PUT answers 204 with no body: the renamed category is the old one with the new name.
    const request$: Observable<Category> = editing
      ? this.categoryService.update(editing.id, dto).pipe(map(() => ({ ...editing, ...dto })))
      : this.categoryService.create(dto);

    request$.subscribe({
      next: (category) => {
        this.isSaving.set(false);
        this.saved.emit(category);
      },
      error: (err) => {
        this.isSaving.set(false);
        if (err?.status === 409) {
          this.errorMessage.set(err?.error?.message ?? this.copy.duplicate);
        } else {
          this.errorMessage.set(this.copy.saveFailed);
        }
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
}
