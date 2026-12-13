import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Observable, of, Subject, throwError } from 'rxjs';
import { Settings } from './settings';
import { AuthService } from '../../../core/auth/auth.service';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import { Category } from '../../../shared/data-access/categories/category.model';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';

const category = { id: 1, name: 'משרד', isGlobal: false } as Category;
const supplier = { id: 7, name: 'ספק לדוגמה', taxId: '123456789' } as Supplier;

describe('Settings', () => {
  let fixture: ComponentFixture<Settings>;
  let categories$: Subject<Category[]>;
  let suppliers$: Subject<Supplier[]>;
  let auth: jasmine.SpyObj<AuthService>;
  let categoryService: jasmine.SpyObj<CategoryService>;
  let supplierService: jasmine.SpyObj<SupplierService>;
  let messages: MessageService;

  const el = () => fixture.nativeElement as HTMLElement;
  const settled = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const openTab = async (label: string) => {
    const tab = Array.from(el().querySelectorAll<HTMLButtonElement>('.st-subnav-item')).find(
      (b) => b.textContent?.trim() === label,
    );
    tab!.click();
    await settled();
  };
  const pageState = () => el().querySelector('app-page-state');
  const retryButton = () =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('app-page-state button')).find((b) =>
      b.textContent?.includes('נסה שוב'),
    );
  const failed = () => throwError(() => new HttpErrorResponse({ status: 500 }));

  beforeEach(async () => {
    categories$ = new Subject();
    suppliers$ = new Subject();
    auth = jasmine.createSpyObj<AuthService>('AuthService', [
      'getCurrentUser',
      'getProfile',
      'updateProfile',
      'logout',
    ]);
    auth.getCurrentUser.and.returnValue({ email: 'user@example.com', username: 'user' } as never);
    auth.getProfile.and.returnValue(new Subject<never>());
    categoryService = jasmine.createSpyObj<CategoryService>('CategoryService', [
      'getAll',
      'delete',
    ]);
    categoryService.getAll.and.callFake(() => categories$.asObservable());
    supplierService = jasmine.createSpyObj<SupplierService>('SupplierService', [
      'getAll',
      'delete',
    ]);
    supplierService.getAll.and.callFake(() => suppliers$.asObservable());

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: CategoryService, useValue: categoryService },
        { provide: SupplierService, useValue: supplierService },
      ],
    });
    fixture = TestBed.createComponent(Settings);
    messages = fixture.debugElement.injector.get(MessageService);
    spyOn(messages, 'add');
    await settled();
  });

  afterEach(() => fixture.destroy());

  describe('list loading', () => {
    it('shows a loading state, not the empty state, until the categories arrive', async () => {
      await openTab('קטגוריות');
      expect(pageState()?.getAttribute('data-state')).toBe('loading');
      expect(el().textContent).not.toContain('לא הוגדרו קטגוריות עדיין');

      categories$.next([category]);
      await settled();
      expect(pageState()).toBeNull();
      expect(el().querySelector('.st-list')?.textContent).toContain('משרד');
    });

    it('shows the empty state once an empty list has loaded', async () => {
      categories$.next([]);
      await openTab('קטגוריות');
      expect(pageState()?.getAttribute('data-state')).toBe('empty');
    });

    it('shows an inline error with a retry when the categories fail to load', async () => {
      categories$.error(new HttpErrorResponse({ status: 500 }));
      await openTab('קטגוריות');

      expect(pageState()?.getAttribute('data-state')).toBe('error');
      expect(pageState()?.getAttribute('role')).toBe('alert');
      expect(pageState()?.textContent).toContain('טעינת הקטגוריות נכשלה');
      expect(el().textContent).not.toContain('לא הוגדרו קטגוריות עדיין');
      expect(messages.add).not.toHaveBeenCalled();

      categoryService.getAll.and.returnValue(of([category]));
      retryButton()!.click();
      await settled();
      expect(categoryService.getAll).toHaveBeenCalledTimes(2);
      expect(pageState()).toBeNull();
      expect(el().querySelector('.st-list')?.textContent).toContain('משרד');
    });

    it('shows an inline error with a retry when the suppliers fail to load', async () => {
      suppliers$.error(new HttpErrorResponse({ status: 500 }));
      await openTab('ספקים');

      expect(pageState()?.getAttribute('data-state')).toBe('error');
      expect(pageState()?.textContent).toContain('טעינת רשימת הספקים נכשלה');
      expect(messages.add).not.toHaveBeenCalled();

      // The retry shows the loading state again until the new answer arrives.
      const retry$ = new Subject<Supplier[]>();
      supplierService.getAll.and.returnValue(retry$.asObservable());
      retryButton()!.click();
      await settled();
      expect(pageState()?.getAttribute('data-state')).toBe('loading');

      retry$.next([supplier]);
      await settled();
      expect(el().querySelector('.st-list')?.textContent).toContain('ספק לדוגמה');
    });

    it('keeps the error state when the retry fails too', async () => {
      suppliers$.error(new HttpErrorResponse({ status: 500 }));
      await openTab('ספקים');
      supplierService.getAll.and.returnValue(failed() as Observable<Supplier[]>);
      retryButton()!.click();
      await settled();
      expect(pageState()?.getAttribute('data-state')).toBe('error');
    });
  });

  describe('profile validation', () => {
    const username = () => el().querySelector<HTMLInputElement>('#set-username')!;
    const budget = () => el().querySelector<HTMLInputElement>('#set-budget')!;
    const submit = async () => {
      el().querySelector<HTMLButtonElement>('.st-form-actions button[type="submit"]')!.click();
      await settled();
    };
    const type = async (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await settled();
    };

    beforeEach(() => document.body.appendChild(el()));
    afterEach(() => el().remove());

    it('shows no field error while the form is valid and untouched', () => {
      expect(el().querySelector('#set-username-error')).toBeNull();
      expect(username().hasAttribute('aria-invalid')).toBeFalse();
      expect(username().hasAttribute('aria-describedby')).toBeFalse();
    });

    it('shows the username error next to the field, not in a toast, and focuses it', async () => {
      await type(username(), '');
      await submit();

      const error = el().querySelector('#set-username-error');
      expect(error?.textContent).toContain('יש למלא שם משתמש תקין');
      expect(username().getAttribute('aria-invalid')).toBe('true');
      expect(username().getAttribute('aria-describedby')).toBe('set-username-error');
      expect(document.activeElement).toBe(username());
      expect(messages.add).not.toHaveBeenCalled();
      expect(auth.updateProfile).not.toHaveBeenCalled();
    });

    it('clears the username error once the field is valid again', async () => {
      await type(username(), '');
      await submit();
      await type(username(), 'new name');

      expect(el().querySelector('#set-username-error')).toBeNull();
      expect(username().hasAttribute('aria-invalid')).toBeFalse();
    });

    it('reports only the budget error, and focuses it, when only the budget is invalid', async () => {
      await type(budget(), '-5');
      await submit();

      expect(el().querySelector('#set-username-error')).toBeNull();
      expect(el().querySelector('#set-budget-hint.st-field-error')?.textContent).toContain(
        'ערך חייב להיות 0 ומעלה',
      );
      expect(budget().getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(budget());
      expect(messages.add).not.toHaveBeenCalled();
    });
  });

  describe('action failures', () => {
    it('keeps a failed profile update up for 8 seconds', async () => {
      auth.updateProfile.and.returnValue(failed() as never);
      spyOn(console, 'error'); // the component logs the failure
      fixture.componentInstance.saveProfile();
      expect(messages.add).toHaveBeenCalledWith(
        jasmine.objectContaining({ severity: 'error', detail: 'עדכון הפרופיל נכשל', life: 8000 }),
      );
    });

    it('keeps the "category in use" warning until the user closes it', () => {
      categoryService.delete.and.returnValue(
        throwError(() => new HttpErrorResponse({ status: 409 })),
      );
      fixture.componentInstance.deleteCategory(category);
      expect(messages.add).toHaveBeenCalledWith(
        jasmine.objectContaining({ severity: 'warn', sticky: true }),
      );
    });

    it('keeps a failed category or supplier delete up for 8 seconds', () => {
      categoryService.delete.and.returnValue(failed());
      supplierService.delete.and.returnValue(failed());
      fixture.componentInstance.deleteCategory(category);
      fixture.componentInstance.deleteSupplier(supplier);
      expect(messages.add).toHaveBeenCalledWith(
        jasmine.objectContaining({ detail: 'מחיקת הקטגוריה נכשלה', life: 8000 }),
      );
      expect(messages.add).toHaveBeenCalledWith(
        jasmine.objectContaining({ detail: 'מחיקת הספק נכשלה', life: 8000 }),
      );
    });

    it('leaves the success toasts at the default duration', () => {
      categoryService.delete.and.returnValue(of(undefined) as never);
      fixture.componentInstance.deleteCategory(category);
      const added = (messages.add as jasmine.Spy).calls.mostRecent().args[0];
      expect(added.severity).toBe('info');
      expect(added.life).toBeUndefined();
      expect(added.sticky).toBeUndefined();
    });
  });
});
