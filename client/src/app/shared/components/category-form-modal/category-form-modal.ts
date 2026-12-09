import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Category, CreateCategoryDto } from '../../data-access/categories/category.model';
import { CategoryService } from '../../data-access/categories/category.service';

@Component({
  selector: 'app-category-form-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule],
  templateUrl: './category-form-modal.html',
})
export class CategoryFormModal implements OnChanges {
  @Input() visible = false;
  @Output() saved = new EventEmitter<Category>();
  @Output() cancelled = new EventEmitter<void>();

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

    const dto: CreateCategoryDto = { name: this.form.value.name.trim() };

    this.categoryService.create(dto).subscribe({
      next: (category) => {
        this.isSaving.set(false);
        this.saved.emit(category);
      },
      error: (err) => {
        this.isSaving.set(false);
        if (err?.status === 409) {
          this.errorMessage.set(err?.error?.message ?? 'קטגוריה בשם זה כבר קיימת.');
        } else {
          this.errorMessage.set('שמירת הקטגוריה נכשלה. נסה שוב.');
        }
      },
    });
  }

  cancel(): void {
    if (this.isSaving()) return;
    this.cancelled.emit();
  }

  /** The dialog has already closed itself, so always tell the parent (keeps `visible` in sync). */
  onHide(): void {
    this.cancelled.emit();
  }

  get nameControl() {
    return this.form.get('name');
  }
}
