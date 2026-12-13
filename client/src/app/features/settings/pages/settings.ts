import { Component, computed, ElementRef, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
  FormsModule,
} from '@angular/forms';

// PrimeNG Imports
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';

import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth.service';
import { ThemeService, Theme } from '../../../core/theme/theme.service';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { SupplierFormModal } from '../../../shared/components/supplier-form-modal/supplier-form-modal';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import { Category } from '../../../shared/data-access/categories/category.model';
import { CategoryFormModal } from '../../../shared/components/category-form-modal/category-form-modal';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';
import { PageState } from '../../../shared/ui/page-state/page-state';

type SettingsTab = 'profile' | 'categories' | 'suppliers';
/** Where a section's list is: the error state stands in for the list, so a failed load
 *  never reads as "nothing defined yet". */
type ListStatus = 'loading' | 'ready' | 'error';

/** A failed action stays up longer than PrimeNG's 3s default, so the user can read it. */
const FAILURE_TOAST_LIFE_MS = 8000;

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    ConfirmDialog,
    ToastModule,
    SupplierFormModal,
    CategoryFormModal,
    TopBarComponent,
    PageState,
  ],
  providers: [MessageService],
  templateUrl: './settings.html',
  styleUrls: ['./settings.css'],
})
export class Settings implements OnInit {
  private fb = inject(FormBuilder);
  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private authService = inject(AuthService);
  private themeService = inject(ThemeService);
  private supplierService = inject(SupplierService);
  private categoryService = inject(CategoryService);
  private host: ElementRef<HTMLElement> = inject(ElementRef);

  /** Current theme — read-only signal exposed by ThemeService. */
  readonly theme = this.themeService.theme;
  /** The theme picker's options, in display order. */
  readonly themeOptions: readonly { value: Theme; label: string; icon: string }[] = [
    { value: 'dark', label: 'כהה', icon: 'pi-moon' },
    { value: 'light', label: 'בהיר', icon: 'pi-sun' },
  ];
  setTheme(t: Theme): void {
    this.themeService.setTheme(t);
  }

  /* Profile form — limited to the two fields that actually exist on the
     Users entity. Email is captured for display only (no update path). */
  profileForm!: FormGroup;
  /** Read-only email derived from the auth state. Email cannot be changed
   *  via this screen — that would require a separate re-auth flow. */
  readonly profileEmail = signal('');
  readonly isSavingProfile = signal(false);

  // Categories data
  readonly categories = signal<Category[]>([]);
  readonly categoriesStatus = signal<ListStatus>('loading');
  readonly showCategoryModal = signal(false);
  readonly isDeletingCategoryId = signal<number | null>(null);

  // Suppliers data
  readonly suppliers = signal<Supplier[]>([]);
  readonly suppliersStatus = signal<ListStatus>('loading');
  readonly showSupplierModal = signal(false);
  /** The supplier being edited in the modal; null when adding one. */
  readonly editingSupplier = signal<Supplier | null>(null);
  readonly isDeletingId = signal<number | null>(null);

  // Delete account: the user must retype their email before the button unlocks.
  readonly showDeleteDialog = signal(false);
  readonly deleteConfirmEmail = signal('');
  readonly isDeletingAccount = signal(false);
  readonly deleteAccountError = signal('');
  readonly canConfirmDelete = computed(
    () =>
      !this.isDeletingAccount() &&
      this.profileEmail() !== '' &&
      this.deleteConfirmEmail().trim().toLowerCase() === this.profileEmail().toLowerCase(),
  );

  /* UI-only tab state for the side-nav. Drives which section is visible;
     does not touch loading/save logic. */
  readonly activeTab = signal<SettingsTab>('profile');
  setTab(tab: SettingsTab) {
    this.activeTab.set(tab);
  }

  ngOnInit() {
    this.initProfileForm();
    this.hydrateProfileFromAuthState();
    this.refreshProfileFromServer();
    this.loadSuppliers();
    this.loadCategories();
  }

  initProfileForm() {
    this.profileForm = this.fb.group({
      username: ['', [Validators.required, Validators.minLength(1)]],
      budget: [0, [Validators.min(0)]],
    });
  }

  /** Synchronous prefill — the auth state is already in localStorage by
   *  the time the route guard lets the user in, so the form has values
   *  before any HTTP round-trip. */
  private hydrateProfileFromAuthState(): void {
    const user = this.authService.getCurrentUser();
    if (!user) return;
    this.profileEmail.set(user.email);
    this.profileForm.patchValue({ username: user.username });
  }

  /** Refreshes profile fields from the server (in case the user updated
   *  the account from another device or the token's payload is stale). */
  private refreshProfileFromServer(): void {
    this.authService.getProfile().subscribe({
      next: (profile) => {
        this.profileEmail.set(profile.email);
        this.profileForm.patchValue({ username: profile.username, budget: profile.budget ?? 0 });
      },
      error: (err) => {
        // Don't blow away the values we already hydrated from auth state.
        console.error('Failed to refresh profile from server', err);
      },
    });
  }

  saveProfile() {
    if (this.profileForm.invalid) {
      // The errors show next to their fields; focus the first one so it is announced.
      this.profileForm.markAllAsTouched();
      const firstInvalid = this.profileForm.get('username')?.invalid ? 'username' : 'budget';
      this.host.nativeElement.querySelector<HTMLInputElement>(`#set-${firstInvalid}`)?.focus();
      return;
    }

    const newUsername = (this.profileForm.value.username as string).trim();
    const rawBudget = Number(this.profileForm.value.budget ?? 0);
    const safeBudget = isNaN(rawBudget) ? 0 : rawBudget;
    this.isSavingProfile.set(true);
    this.authService.updateProfile(newUsername, safeBudget).subscribe({
      next: (profile) => {
        this.isSavingProfile.set(false);
        this.profileForm.patchValue({ username: profile.username, budget: profile.budget ?? 0 });
        this.messageService.add({
          severity: 'success',
          summary: 'נשמר',
          detail: 'הפרופיל עודכן בהצלחה',
        });
      },
      error: (err) => {
        this.isSavingProfile.set(false);
        console.error('Failed to update profile', err);
        this.messageService.add({
          severity: 'error',
          summary: 'שגיאה',
          detail: 'עדכון הפרופיל נכשל',
          life: FAILURE_TOAST_LIFE_MS,
        });
      },
    });
  }

  // ── Delete account ───────────────────────────────────────────────────────

  openDeleteDialog(): void {
    this.deleteConfirmEmail.set('');
    this.deleteAccountError.set('');
    this.showDeleteDialog.set(true);
  }

  closeDeleteDialog(): void {
    if (this.isDeletingAccount()) return;
    this.showDeleteDialog.set(false);
  }

  /** DELETE /api/account, then sign out. The server re-checks the typed email. */
  deleteAccount(): void {
    if (!this.canConfirmDelete()) return;

    this.isDeletingAccount.set(true);
    this.deleteAccountError.set('');
    this.http
      .delete<void>(`${environment.apiUrl}/account`, {
        body: { email: this.deleteConfirmEmail().trim() },
      })
      .subscribe({
        next: () => {
          this.isDeletingAccount.set(false);
          this.showDeleteDialog.set(false);
          this.authService.logout();
        },
        error: (err) => {
          this.isDeletingAccount.set(false);
          this.deleteAccountError.set(
            err?.status === 400 ? 'האימייל שהוקלד לא תואם לחשבון.' : 'מחיקת החשבון נכשלה. נסה שוב.',
          );
        },
      });
  }

  // ── Categories ───────────────────────────────────────────────────────────

  loadCategories(): void {
    this.categoriesStatus.set('loading');
    this.categoryService.getAll().subscribe({
      next: (data) => {
        this.categories.set(data);
        this.categoriesStatus.set('ready');
      },
      error: () => this.categoriesStatus.set('error'),
    });
  }

  onCategoryCreated(category: Category): void {
    this.categories.update((list) => [...list, category]);
    this.showCategoryModal.set(false);
    this.messageService.add({
      severity: 'success',
      summary: 'נוספה',
      detail: `הקטגוריה "${category.name}" נוספה`,
    });
  }

  deleteCategory(category: Category): void {
    if (category.isGlobal) return;
    this.isDeletingCategoryId.set(category.id);
    this.categoryService.delete(category.id).subscribe({
      next: () => {
        this.categories.update((list) => list.filter((c) => c.id !== category.id));
        this.isDeletingCategoryId.set(null);
        this.messageService.add({
          severity: 'info',
          summary: 'נמחקה',
          detail: `הקטגוריה "${category.name}" נמחקה`,
        });
      },
      error: (err) => {
        this.isDeletingCategoryId.set(null);
        if (err?.status === 409) {
          this.messageService.add({
            severity: 'warn',
            summary: 'לא ניתן למחוק',
            detail: 'הקטגוריה משויכת לפריטי חשבונית קיימים.',
            // It explains why nothing happened, so it stays until the user closes it.
            sticky: true,
          });
        } else {
          this.messageService.add({
            severity: 'error',
            summary: 'שגיאה',
            detail: 'מחיקת הקטגוריה נכשלה',
            life: FAILURE_TOAST_LIFE_MS,
          });
        }
      },
    });
  }

  // ── Suppliers ────────────────────────────────────────────────────────────

  loadSuppliers(): void {
    this.suppliersStatus.set('loading');
    this.supplierService.getAll().subscribe({
      next: (data) => {
        this.suppliers.set(data);
        this.suppliersStatus.set('ready');
      },
      error: () => this.suppliersStatus.set('error'),
    });
  }

  /** Null: add a new supplier. */
  openSupplierModal(supplier: Supplier | null): void {
    this.editingSupplier.set(supplier);
    this.showSupplierModal.set(true);
  }

  onSupplierSaved(supplier: Supplier): void {
    const edited = this.editingSupplier() !== null;
    this.suppliers.update((list) =>
      edited ? list.map((s) => (s.id === supplier.id ? supplier : s)) : [...list, supplier],
    );
    this.showSupplierModal.set(false);
    this.editingSupplier.set(null);
    this.messageService.add({
      severity: 'success',
      summary: edited ? 'עודכן' : 'נוסף',
      detail: edited ? `הספק "${supplier.name}" עודכן` : `הספק "${supplier.name}" נוסף בהצלחה`,
    });
  }

  deleteSupplier(supplier: Supplier): void {
    this.isDeletingId.set(supplier.id);
    this.supplierService.delete(supplier.id).subscribe({
      next: () => {
        this.suppliers.update((list) => list.filter((s) => s.id !== supplier.id));
        this.isDeletingId.set(null);
        this.messageService.add({
          severity: 'info',
          summary: 'נמחק',
          detail: `הספק "${supplier.name}" נמחק`,
        });
      },
      error: () => {
        this.isDeletingId.set(null);
        this.messageService.add({
          severity: 'error',
          summary: 'שגיאה',
          detail: 'מחיקת הספק נכשלה',
          life: FAILURE_TOAST_LIFE_MS,
        });
      },
    });
  }
}
