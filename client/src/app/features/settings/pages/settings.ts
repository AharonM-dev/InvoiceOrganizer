import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';

import { environment } from '../../../../environments/environment';
import { COPY } from '../../../core/copy/he';
import { AuthService, ProfileDto, ReportingPeriodLength } from '../../../core/auth/auth.service';
import { Device } from '../../../layout/shell/device';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import { Category } from '../../../shared/data-access/categories/category.model';
import { SupplierFormModal } from '../../../shared/components/supplier-form-modal/supplier-form-modal';
import { CategoryFormModal } from '../../../shared/components/category-form-modal/category-form-modal';
import { PageState } from '../../../shared/ui/page-state/page-state';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { RowActions } from '../ui/row-actions/row-actions';
import { SettingsConfirm } from '../ui/settings-confirm/settings-confirm';

/** Where a section's data is: the error state stands in for it, so a failed load never reads as
 *  "nothing defined yet". */
type LoadStatus = 'loading' | 'ready' | 'error';

/** The delete waiting for the user's confirmation. */
type PendingDelete = { kind: 'supplier'; item: Supplier } | { kind: 'category'; item: Category };

const copy = COPY.settings;

/**
 * Settings: one screen with five sections (spec §4.5, B3 §7): profile, reporting period, suppliers
 * with their default category, categories, and delete account last.
 *
 * Layout by width (settings.css): the sections stack under a list of links on a phone and a tablet
 * (up to 640 wide there); on a desktop a fixed table of contents sits at the inline start. Lists are
 * two-line rows on a phone and tables from 768; edits and confirmations are bottom sheets on a
 * phone and centred dialogs from 768.
 */
@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    ReactiveFormsModule,
    FormsModule,
    SupplierFormModal,
    CategoryFormModal,
    TopBarComponent,
    PageState,
    RowActions,
    SettingsConfirm,
  ],
  templateUrl: './settings.html',
  styleUrls: ['./settings.css'],
})
export class Settings implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly supplierService = inject(SupplierService);
  private readonly categoryService = inject(CategoryService);
  private readonly toast = inject(ToastService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly device = inject(Device);

  protected readonly copy = copy;
  protected readonly retryLabel = COPY.common.retry;

  /**
   * A demo account (D-30, jj): a note instead of its generated email, and "סיים את ההדגמה" with
   * one plain confirmation instead of deleting by typing the email.
   */
  readonly isDemo = signal(false);

  protected readonly sections = computed(() => [
    { id: 'st-profile', label: copy.sections.profile },
    { id: 'st-period', label: copy.sections.period },
    { id: 'st-suppliers', label: copy.sections.suppliers },
    { id: 'st-categories', label: copy.sections.categories },
    {
      id: 'st-delete-account',
      label: this.isDemo() ? copy.deleteAccount.demo.section : copy.sections.deleteAccount,
    },
  ]);

  protected readonly periodOptions: { value: ReportingPeriodLength; label: string }[] = [
    { value: 'Month', label: copy.period.month },
    { value: 'TwoMonths', label: copy.period.twoMonths },
  ];

  // ── Profile and reporting period ─────────────────────────────────────────

  /** The profile as last loaded or saved. The period PUT takes the saved username from it. */
  readonly profile = signal<ProfileDto | null>(null);
  readonly profileStatus = signal<LoadStatus>('loading');
  readonly profileForm = this.fb.nonNullable.group({
    username: ['', [Validators.required, Validators.pattern(/\S/)]],
  });
  /** Read only: the email is the login key (no endpoint changes it). */
  readonly profileEmail = signal('');
  readonly isSavingProfile = signal(false);

  /** The selected length; set at once on a choice and put back if the save fails. */
  readonly period = signal<ReportingPeriodLength | null>(null);
  readonly isSavingPeriod = signal(false);

  // ── Suppliers and categories ─────────────────────────────────────────────

  readonly suppliers = signal<Supplier[]>([]);
  readonly suppliersStatus = signal<LoadStatus>('loading');
  readonly showSupplierModal = signal(false);
  /** The supplier being edited in the modal; null when adding one. */
  readonly editingSupplier = signal<Supplier | null>(null);

  readonly categories = signal<Category[]>([]);
  readonly categoriesStatus = signal<LoadStatus>('loading');
  readonly showCategoryModal = signal(false);
  /** The category being renamed in the modal; null when adding one. */
  readonly editingCategory = signal<Category | null>(null);

  private readonly categoryNames = computed(
    () => new Map(this.categories().map((c) => [c.id, c.name])),
  );

  readonly pendingDelete = signal<PendingDelete | null>(null);
  readonly isDeleting = signal(false);
  /** How many suppliers lose their default when the pending category is deleted (FK SetNull). */
  readonly suppliersLosingDefault = computed(() => {
    const pending = this.pendingDelete();
    if (pending?.kind !== 'category') return 0;
    return this.suppliers().filter((s) => s.defaultCategoryId === pending.item.id).length;
  });
  readonly deleteMessage = computed(() => {
    const pending = this.pendingDelete();
    if (!pending) return '';
    return pending.kind === 'supplier'
      ? copy.suppliers.deleteMessage(pending.item.name)
      : copy.categories.deleteMessage(pending.item.name);
  });

  // ── Delete account ───────────────────────────────────────────────────────

  /** The user must retype their email before the button unlocks; a demo account needn't. */
  readonly showDeleteDialog = signal(false);
  readonly deleteConfirmEmail = signal('');
  readonly isDeletingAccount = signal(false);
  readonly deleteAccountError = signal('');
  readonly canConfirmDelete = computed(
    () =>
      !this.isDeletingAccount() &&
      (this.isDemo() ||
        (this.profileEmail() !== '' &&
          this.deleteConfirmEmail().trim().toLowerCase() === this.profileEmail().toLowerCase())),
  );

  ngOnInit(): void {
    this.hydrateProfileFromAuthState();
    this.loadProfile();
    this.loadSuppliers();
    this.loadCategories();
  }

  // ── Section links ────────────────────────────────────────────────────────

  /**
   * The app has a <base href>, so a bare "#id" link would leave the page. Scroll the page's own
   * scroll container (the shell's main, under the shell's fixed top bar) so the section's top sits
   * its scroll-margin-top below the top, then move focus to its heading, so the keyboard and the screen reader
   * continue from there. Not scrollIntoView: near the end of the page it also scrolls the shell's
   * overflow-hidden wrapper, pushing the top bar out of view.
   */
  jumpTo(event: Event, id: string): void {
    const section = this.host.nativeElement.querySelector<HTMLElement>(`#${id}`);
    if (!section) return;
    event.preventDefault();
    const scroller = scrollParent(section);
    const margin = parseFloat(getComputedStyle(section).scrollMarginBlockStart) || 0;
    const top =
      scroller.scrollTop +
      section.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      margin;
    const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    scroller.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
    section.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }

  // ── Profile ──────────────────────────────────────────────────────────────

  /** The auth state is in localStorage once the guard lets the user in: show the name at once. */
  private hydrateProfileFromAuthState(): void {
    const user = this.authService.getCurrentUser();
    if (!user) return;
    this.profileEmail.set(user.email);
    this.isDemo.set(!!user.isDemo);
    this.profileForm.patchValue({ username: user.username });
  }

  loadProfile(): void {
    this.profileStatus.set('loading');
    this.authService.getProfile().subscribe({
      next: (profile) => {
        this.profile.set(profile);
        this.profileEmail.set(profile.email);
        this.isDemo.set(profile.isDemo);
        // Keep what the user may have typed meanwhile.
        if (!this.profileForm.dirty) this.profileForm.patchValue({ username: profile.username });
        this.period.set(profile.reportingPeriod);
        this.profileStatus.set('ready');
      },
      // Saving needs the loaded profile, so without one the section offers a retry instead.
      error: () => this.profileStatus.set('error'),
    });
  }

  saveProfile(): void {
    // Both saves PUT the whole profile: one at a time, or the later one writes back the older name.
    if (this.isSavingProfile() || this.isSavingPeriod()) return;
    const profile = this.profile();
    if (!profile) return;
    if (this.profileForm.invalid) {
      // The error shows under the field; focus it so it is announced.
      this.profileForm.markAllAsTouched();
      this.host.nativeElement.querySelector<HTMLInputElement>('#set-username')?.focus();
      return;
    }

    this.isSavingProfile.set(true);
    this.authService
      .updateProfile({
        username: this.profileForm.getRawValue().username.trim(),
      })
      .subscribe({
        next: (saved) => {
          this.isSavingProfile.set(false);
          this.profile.set(saved);
          this.profileForm.reset({ username: saved.username });
          this.toast.show({ text: copy.profile.saved });
        },
        error: (err) => {
          this.isSavingProfile.set(false);
          this.toast.show({ text: failure(err, copy.profile.saveFailed), tone: 'error' });
        },
      });
  }

  // ── Reporting period ─────────────────────────────────────────────────────

  /** Saves on choice. The PUT sends the saved username, not one still being typed above. */
  choosePeriod(value: ReportingPeriodLength): void {
    const profile = this.profile();
    const previous = this.period();
    if (!profile || value === previous) return;
    if (this.isSavingPeriod() || this.isSavingProfile()) {
      // One profile save at a time (both PUT the username): put the radios back on the current choice.
      this.syncPeriodRadios();
      return;
    }

    this.period.set(value);
    this.isSavingPeriod.set(true);
    this.authService
      .updateProfile({ username: profile.username, reportingPeriod: value })
      .subscribe({
        next: (saved) => {
          this.isSavingPeriod.set(false);
          this.profile.set(saved);
          this.period.set(saved.reportingPeriod);
          this.toast.show({ text: copy.period.saved });
        },
        error: (err) => {
          this.isSavingPeriod.set(false);
          this.period.set(previous);
          // If no render ran since the choice, the signal is back where the bindings last saw it
          // and they won't redraw: set the radios directly.
          this.syncPeriodRadios();
          this.toast.show({ text: failure(err, copy.period.saveFailed), tone: 'error' });
        },
      });
  }

  /** Puts the radios on `period()` where the [checked] bindings won't redraw them. */
  private syncPeriodRadios(): void {
    for (const radio of this.host.nativeElement.querySelectorAll<HTMLInputElement>(
      'input[name="st-period"]',
    )) {
      radio.checked = radio.value === this.period();
    }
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

  /** The default category's name, "ללא קטגוריה" when there is none (spec §5.3). */
  categoryLabel(supplier: Supplier): string {
    const id = supplier.defaultCategoryId;
    if (id == null) return copy.suppliers.noCategory;
    // Until the categories load (or if they fail) the name is unknown, not "none".
    return (
      this.categoryNames().get(id) ??
      (this.categoriesStatus() === 'ready' ? copy.suppliers.noCategory : '—')
    );
  }

  /** Null: add a new supplier. */
  openSupplierModal(supplier: Supplier | null): void {
    this.editingSupplier.set(supplier);
    this.showSupplierModal.set(true);
  }

  closeSupplierModal(): void {
    this.showSupplierModal.set(false);
    this.editingSupplier.set(null);
  }

  onSupplierSaved(supplier: Supplier): void {
    const edited = this.editingSupplier() !== null;
    this.suppliers.update((list) =>
      edited ? list.map((s) => (s.id === supplier.id ? supplier : s)) : [...list, supplier],
    );
    this.closeSupplierModal();
    this.toast.show({
      text: edited ? copy.suppliers.updated : copy.suppliers.added,
      detail: supplier.name,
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

  /** Null: add a new category. */
  openCategoryModal(category: Category | null): void {
    if (category?.isGlobal) return;
    this.editingCategory.set(category);
    this.showCategoryModal.set(true);
  }

  closeCategoryModal(): void {
    this.showCategoryModal.set(false);
    this.editingCategory.set(null);
  }

  onCategorySaved(category: Category): void {
    const renamed = this.editingCategory() !== null;
    this.categories.update((list) =>
      renamed ? list.map((c) => (c.id === category.id ? category : c)) : [...list, category],
    );
    this.closeCategoryModal();
    this.toast.show({
      text: renamed ? copy.categories.renamed : copy.categories.added,
      detail: category.name,
    });
  }

  // ── Deleting a supplier or a category: asked first (G1 note, B1 I-43/I-44) ──

  askDelete(pending: PendingDelete): void {
    if (pending.kind === 'category' && pending.item.isGlobal) return;
    this.pendingDelete.set(pending);
  }

  cancelDelete(): void {
    if (this.isDeleting()) return;
    this.pendingDelete.set(null);
  }

  confirmDelete(): void {
    const pending = this.pendingDelete();
    if (!pending || this.isDeleting()) return;
    this.isDeleting.set(true);
    const request$ =
      pending.kind === 'supplier'
        ? this.supplierService.delete(pending.item.id)
        : this.categoryService.delete(pending.item.id);

    request$.subscribe({
      next: () => {
        this.isDeleting.set(false);
        this.pendingDelete.set(null);
        // The row and its "⋯" button go, so the confirmation can't return focus there: the list's
        // heading takes it, and the keyboard and the screen reader continue from that section.
        this.focusHeadingAfterRender(
          pending.kind === 'supplier' ? 'st-suppliers' : 'st-categories',
        );
        if (pending.kind === 'supplier') {
          this.suppliers.update((list) => list.filter((s) => s.id !== pending.item.id));
          this.toast.show({ text: copy.suppliers.deleted, detail: pending.item.name });
        } else {
          const id = pending.item.id;
          this.categories.update((list) => list.filter((c) => c.id !== id));
          // The database clears it as the default of its suppliers (FK SetNull): match that here.
          this.suppliers.update((list) =>
            list.map((s) => (s.defaultCategoryId === id ? { ...s, defaultCategoryId: null } : s)),
          );
          this.toast.show({ text: copy.categories.deleted, detail: pending.item.name });
        }
      },
      // The confirmation closes and the toast says why nothing happened; the row stays.
      error: (err) => {
        this.isDeleting.set(false);
        this.pendingDelete.set(null);
        this.toast.show({ text: deleteFailure(pending, err), tone: 'error' });
      },
    });
  }

  private focusHeadingAfterRender(sectionId: string): void {
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`#${sectionId} h2`)?.focus(),
      { injector: this.injector },
    );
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

  /**
   * DELETE /api/account, then sign out. The server re-checks the typed email; a demo account
   * sends none.
   */
  deleteAccount(): void {
    if (!this.canConfirmDelete()) return;

    const demo = this.isDemo();
    this.isDeletingAccount.set(true);
    this.deleteAccountError.set('');
    this.http
      .delete<void>(`${environment.apiUrl}/account`, {
        body: demo ? {} : { email: this.deleteConfirmEmail().trim() },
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
            demo
              ? failure(err, copy.deleteAccount.demo.failed)
              : err?.status === 400
                ? copy.deleteAccount.mismatch
                : failure(err, copy.deleteAccount.failed),
          );
        },
      });
  }
}

/** The nearest ancestor that scrolls vertically; the document's scroller when there is none. */
function scrollParent(element: HTMLElement): HTMLElement {
  for (let el = element.parentElement; el; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return el;
  }
  return (element.ownerDocument.scrollingElement as HTMLElement) ?? element.ownerDocument.body;
}

/** The server could not be reached (status 0): say so; otherwise the action's own message. */
function failure(err: unknown, fallback: string): string {
  return err instanceof HttpErrorResponse && err.status === 0 ? COPY.errors.network : fallback;
}

/**
 * Why a delete failed. A supplier with invoices: the server sends a plain English string, so the
 * Hebrew is ours. A category in use: the server's Hebrew `{ message }` (it covers lines and
 * headers).
 */
function deleteFailure(pending: PendingDelete, err: unknown): string {
  const status = err instanceof HttpErrorResponse ? err.status : undefined;
  if (pending.kind === 'supplier') {
    return status === 409 ? copy.suppliers.inUse : failure(err, copy.suppliers.deleteFailed);
  }
  if (status === 409) {
    const message = (err as HttpErrorResponse).error?.message;
    return typeof message === 'string' && message ? message : copy.categories.inUse;
  }
  return failure(err, copy.categories.deleteFailed);
}
