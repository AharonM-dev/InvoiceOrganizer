import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { Settings } from './settings';
import { AuthService, ProfileDto } from '../../../core/auth/auth.service';
import { Device } from '../../../layout/shell/device';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import { Category } from '../../../shared/data-access/categories/category.model';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { SupplierFormModal } from '../../../shared/components/supplier-form-modal/supplier-form-modal';
import { CategoryFormModal } from '../../../shared/components/category-form-modal/category-form-modal';
import { By } from '@angular/platform-browser';

const office: Category = { id: 1, name: 'משרד', isGlobal: false };
const fuel: Category = { id: 2, name: 'דלק', isGlobal: false };
const shared: Category = { id: 3, name: 'כללי', isGlobal: true };
const acme: Supplier = { id: 7, name: 'ספק לדוגמה', taxId: '123456789', defaultCategoryId: 1 };
const plain: Supplier = { id: 8, name: 'ספק בלי קטגוריה', taxId: null, defaultCategoryId: null };
const profile: ProfileDto = {
  id: 'u1',
  email: 'user@example.com',
  username: 'user',
  reportingPeriod: 'Month',
  isDemo: false,
};

describe('Settings', () => {
  let fixture: ComponentFixture<Settings>;
  let profile$: Subject<ProfileDto>;
  let categories$: Subject<Category[]>;
  let suppliers$: Subject<Supplier[]>;
  let auth: jasmine.SpyObj<AuthService>;
  let categoryService: jasmine.SpyObj<CategoryService>;
  let supplierService: jasmine.SpyObj<SupplierService>;
  let toast: jasmine.SpyObj<ToastService>;
  let device: {
    phone: ReturnType<typeof signal<boolean>>;
    desktop: ReturnType<typeof signal<boolean>>;
  };

  const el = () => fixture.nativeElement as HTMLElement;
  const settled = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const failed = (status = 500, error: unknown = null) =>
    throwError(() => new HttpErrorResponse({ status, error }));
  const section = (id: string) => el().querySelector<HTMLElement>(`#${id}`)!;
  const pageState = (id: string) => section(id).querySelector('app-page-state');
  const buttonIn = (root: ParentNode, text: string) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes(text),
    );
  const openDialog = () =>
    Array.from(document.querySelectorAll<HTMLDialogElement>('dialog')).find((d) => d.open);
  const toasts = () => toast.show.calls.allArgs().map(([t]) => t);

  /** Opens the row's "⋯" and chooses an action (menu on desktop, sheet on a phone). */
  async function rowAction(name: string, action: string): Promise<void> {
    el().querySelector<HTMLButtonElement>(`[aria-label="פעולות עבור ${name}"]`)!.click();
    await settled();
    const container = device.phone()
      ? openDialog()!
      : el().querySelector('.wf-menu-panel:not([hidden])')!;
    buttonIn(container, action)!.click();
    await settled();
    await settled();
  }

  async function loadAll(): Promise<void> {
    profile$.next(profile);
    categories$.next([office, fuel, shared]);
    suppliers$.next([acme, plain]);
    await settled();
  }

  beforeEach(async () => {
    profile$ = new Subject();
    categories$ = new Subject();
    suppliers$ = new Subject();
    auth = jasmine.createSpyObj<AuthService>('AuthService', [
      'getCurrentUser',
      'getProfile',
      'updateProfile',
      'logout',
    ]);
    auth.getCurrentUser.and.returnValue({ email: 'user@example.com', username: 'user' } as never);
    auth.getProfile.and.callFake(() => profile$.asObservable());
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
    toast = jasmine.createSpyObj<ToastService>('ToastService', ['show']);
    device = { phone: signal(false), desktop: signal(true) };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: CategoryService, useValue: categoryService },
        { provide: SupplierService, useValue: supplierService },
        { provide: ToastService, useValue: toast },
        { provide: Device, useValue: device },
      ],
    });
    fixture = TestBed.createComponent(Settings);
    document.body.appendChild(el());
    await settled();
  });

  afterEach(() => {
    openDialog()?.close();
    fixture.destroy();
    el().remove();
  });

  it('is one screen: five sections in order, each with a heading, and a link to each', async () => {
    await loadAll();
    const ids = Array.from(el().querySelectorAll('.st-sections > section')).map((s) => s.id);
    expect(ids).toEqual([
      'st-profile',
      'st-period',
      'st-suppliers',
      'st-categories',
      'st-delete-account',
    ]);
    for (const id of ids) expect(section(id).querySelector('h2')).not.toBeNull();
    const links = Array.from(el().querySelectorAll<HTMLAnchorElement>('.st-toc-link'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(ids.map((id) => `/settings#${id}`));
    // No tabs.
    expect(el().querySelector('[role="tab"], .st-subnav')).toBeNull();
  });

  it('a section link moves focus to its heading and stays on the page', async () => {
    await loadAll();
    const link = el().querySelectorAll<HTMLAnchorElement>('.st-toc-link')[3];
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(section('st-categories').querySelector('h2'));
  });

  describe('profile', () => {
    const username = () => el().querySelector<HTMLInputElement>('#set-username')!;
    const submit = async () => {
      buttonIn(section('st-profile'), 'שמור שינויים')!.click();
      await settled();
    };
    const type = async (value: string) => {
      username().value = value;
      username().dispatchEvent(new Event('input'));
      await settled();
    };

    it('shows the name at once from the signed-in user, and the email read only', async () => {
      expect(username().value).toBe('user');
      expect(el().querySelector<HTMLInputElement>('#set-email')!.readOnly).toBeTrue();
      // Saving waits for the profile.
      expect(buttonIn(section('st-profile'), 'שמור שינויים')!.disabled).toBeTrue();
    });

    it('sends the username and no period', async () => {
      await loadAll();
      auth.updateProfile.and.returnValue(of({ ...profile, username: 'new name' }));
      await type('  new name ');
      await submit();
      expect(auth.updateProfile).toHaveBeenCalledOnceWith({ username: 'new name' });
      expect(toasts()).toContain(jasmine.objectContaining({ text: 'הפרופיל נשמר' }));
    });

    it('refuses an empty username next to the field, and focuses it', async () => {
      await loadAll();
      await type('   ');
      await submit();

      const error = el().querySelector('#set-username-error');
      expect(error?.textContent).toContain('יש למלא שם משתמש');
      expect(username().getAttribute('aria-invalid')).toBe('true');
      expect(username().getAttribute('aria-describedby')).toBe('set-username-error');
      expect(document.activeElement).toBe(username());
      expect(auth.updateProfile).not.toHaveBeenCalled();
    });

    it('reports a failed save in a toast', async () => {
      await loadAll();
      auth.updateProfile.and.returnValue(failed() as never);
      await submit();
      expect(toasts()).toContain(
        jasmine.objectContaining({ text: 'שמירת הפרופיל נכשלה. נסה שוב.', tone: 'error' }),
      );
    });

    it('says the server is unreachable on a network failure (D-25 wording)', async () => {
      await loadAll();
      auth.updateProfile.and.returnValue(failed(0) as never);
      await submit();
      expect(toasts()).toContain(
        jasmine.objectContaining({ text: 'לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שוב.' }),
      );
    });

    it('offers a retry instead of the form when the profile fails to load', async () => {
      profile$.error(new HttpErrorResponse({ status: 500 }));
      await settled();
      expect(pageState('st-profile')?.textContent).toContain('טעינת הפרופיל נכשלה');
      expect(el().querySelector('#set-username')).toBeNull();
      expect(pageState('st-period')).not.toBeNull();

      auth.getProfile.and.returnValue(of(profile));
      buttonIn(pageState('st-profile')!, 'נסה שוב')!.click();
      await settled();
      expect(el().querySelector('#set-username')).not.toBeNull();
    });
  });

  describe('reporting period', () => {
    const radio = (value: string) =>
      el().querySelector<HTMLInputElement>(`input[name="st-period"][value="${value}"]`)!;
    const choose = async (value: string) => {
      radio(value).click();
      await settled();
    };

    it('selects the stored length on load', async () => {
      profile$.next({ ...profile, reportingPeriod: 'TwoMonths' });
      await settled();
      expect(radio('TwoMonths').checked).toBeTrue();
      expect(radio('Month').checked).toBeFalse();
      expect(section('st-period').textContent).toContain('נשמרים לכל אורך תקופה בנפרד');
    });

    it('is one row (the segmented control) on a desktop and 48px rows below', async () => {
      await loadAll();
      expect(section('st-period').querySelector('fieldset.wf-segmented')).not.toBeNull();

      device.desktop.set(false);
      await settled();
      expect(section('st-period').querySelector('fieldset.wf-segmented')).toBeNull();
      const option = section('st-period').querySelector<HTMLElement>('.st-period-option')!;
      expect(option.getBoundingClientRect().height).toBeGreaterThanOrEqual(48);
    });

    it('saves a choice with the saved username, and reports it', async () => {
      await loadAll();
      // A name still being typed above is not saved by the period.
      el().querySelector<HTMLInputElement>('#set-username')!.value = 'typing…';
      auth.updateProfile.and.returnValue(of({ ...profile, reportingPeriod: 'TwoMonths' }));
      await choose('TwoMonths');

      expect(auth.updateProfile).toHaveBeenCalledOnceWith({
        username: 'user',
        reportingPeriod: 'TwoMonths',
      });
      expect(radio('TwoMonths').checked).toBeTrue();
      expect(toasts()).toContain(jasmine.objectContaining({ text: 'תקופת הדיווח עודכנה' }));
    });

    it('puts the selection back and shows the error when the save fails', async () => {
      await loadAll();
      auth.updateProfile.and.returnValue(failed() as never);
      await choose('TwoMonths');

      expect(radio('Month').checked).toBeTrue();
      expect(radio('TwoMonths').checked).toBeFalse();
      expect(toasts()).toContain(
        jasmine.objectContaining({ text: 'שמירת תקופת הדיווח נכשלה. נסה שוב.', tone: 'error' }),
      );
    });

    it('sends one save at a time', async () => {
      await loadAll();
      const pending = new Subject<ProfileDto>();
      auth.updateProfile.and.returnValue(pending);
      await choose('TwoMonths');
      await choose('Month');
      expect(auth.updateProfile).toHaveBeenCalledTimes(1);
      expect(radio('TwoMonths').checked).toBeTrue();
    });

    it('waits for a profile save, which would otherwise be overwritten with the old name', async () => {
      await loadAll();
      const pending = new Subject<ProfileDto>();
      auth.updateProfile.and.returnValue(pending);
      const name = el().querySelector<HTMLInputElement>('#set-username')!;
      name.value = 'new name';
      name.dispatchEvent(new Event('input'));
      buttonIn(section('st-profile'), 'שמור שינויים')!.click();
      await settled();
      await choose('TwoMonths');
      expect(auth.updateProfile).toHaveBeenCalledTimes(1);
      expect(radio('Month').checked).toBeTrue();

      pending.next({ ...profile, username: 'new name' });
      pending.complete();
      auth.updateProfile.and.returnValue(
        of({ ...profile, username: 'new name', reportingPeriod: 'TwoMonths' }),
      );
      await choose('TwoMonths');
      expect(auth.updateProfile).toHaveBeenCalledWith({
        username: 'new name',
        reportingPeriod: 'TwoMonths',
      });
    });
  });

  describe('suppliers', () => {
    it("shows each supplier's default category, or that it has none", async () => {
      await loadAll();
      const rows = Array.from(section('st-suppliers').querySelectorAll('tbody tr'));
      expect(rows[0].textContent).toContain('משרד');
      expect(rows[1].textContent).toContain('ללא קטגוריה');
    });

    it('adds and edits through the modal, with the categories for the default', async () => {
      await loadAll();
      const modal = fixture.debugElement.query(By.directive(SupplierFormModal))
        .componentInstance as SupplierFormModal;
      expect(modal.categories.length).toBe(3);

      buttonIn(section('st-suppliers'), 'הוסף ספק')!.click();
      await settled();
      expect(modal.visible).toBeTrue();
      expect(modal.supplier).toBeNull();
      modal.saved.emit({ id: 9, name: 'חדש', taxId: '1', defaultCategoryId: 2 });
      await settled();
      expect(section('st-suppliers').textContent).toContain('חדש');

      await rowAction(acme.name, 'ערוך');
      expect(modal.visible).toBeTrue();
      expect(modal.supplier).toBe(acme);
      modal.saved.emit({ ...acme, name: 'שם חדש', defaultCategoryId: 2 });
      await settled();
      const first = section('st-suppliers').querySelector('tbody tr')!;
      expect(first.textContent).toContain('שם חדש');
      expect(first.textContent).toContain('דלק');
      expect(toasts().map((t) => t.text)).toEqual(['הספק נוסף', 'הספק עודכן']);
    });

    it('asks before deleting, and cancelling deletes nothing', async () => {
      await loadAll();
      await rowAction(acme.name, 'מחק');
      const dialog = openDialog()!;
      expect(dialog.textContent).toContain('מחיקת ספק');
      expect(dialog.textContent).toContain(`הספק "${acme.name}" יימחק`);

      buttonIn(dialog, 'ביטול')!.click();
      await settled();
      expect(openDialog()).toBeUndefined();
      expect(supplierService.delete).not.toHaveBeenCalled();
    });

    it('deletes on confirm', async () => {
      await loadAll();
      supplierService.delete.and.returnValue(of(undefined));
      await rowAction(acme.name, 'מחק');
      buttonIn(openDialog()!, 'מחק ספק')!.click();
      await settled();

      expect(supplierService.delete).toHaveBeenCalledOnceWith(7);
      expect(section('st-suppliers').textContent).not.toContain(acme.name);
      expect(openDialog()).toBeUndefined();
      // The row's "⋯" is gone: focus goes to the list's heading.
      await settled();
      expect(document.activeElement).toBe(section('st-suppliers').querySelector('h2'));
      expect(toasts()).toContain(
        jasmine.objectContaining({ text: 'הספק נמחק', detail: acme.name }),
      );
    });

    it('keeps the row and says why when the supplier has invoices (409)', async () => {
      await loadAll();
      supplierService.delete.and.returnValue(
        failed(409, 'Cannot delete supplier with invoices') as never,
      );
      await rowAction(acme.name, 'מחק');
      buttonIn(openDialog()!, 'מחק ספק')!.click();
      await settled();

      expect(section('st-suppliers').textContent).toContain(acme.name);
      expect(toasts()).toContain(
        jasmine.objectContaining({
          text: 'אי אפשר למחוק את הספק, כי יש לו חשבוניות.',
          tone: 'error',
        }),
      );
    });

    it('shows a loading state, then an inline error with a retry', async () => {
      expect(pageState('st-suppliers')?.getAttribute('data-state')).toBe('loading');
      suppliers$.error(new HttpErrorResponse({ status: 500 }));
      await settled();
      expect(pageState('st-suppliers')?.textContent).toContain('טעינת רשימת הספקים נכשלה');

      supplierService.getAll.and.returnValue(of([acme]));
      buttonIn(pageState('st-suppliers')!, 'נסה שוב')!.click();
      await settled();
      expect(pageState('st-suppliers')).toBeNull();
      expect(section('st-suppliers').textContent).toContain(acme.name);
    });

    it('shows the empty state once an empty list has loaded', async () => {
      suppliers$.next([]);
      await settled();
      expect(pageState('st-suppliers')?.getAttribute('data-state')).toBe('empty');
    });
  });

  describe('categories', () => {
    const rowOf = (name: string) =>
      Array.from(section('st-categories').querySelectorAll('tbody tr')).find((r) =>
        r.textContent?.includes(name),
      )!;

    it('global categories show the tag and have no actions', async () => {
      await loadAll();
      expect(rowOf('כללי').textContent).toContain('ברירת מחדל');
      expect(rowOf('כללי').querySelector('app-row-actions')).toBeNull();
      expect(rowOf('משרד').querySelector('app-row-actions')).not.toBeNull();
    });

    it('adds and renames through the modal', async () => {
      await loadAll();
      const modal = fixture.debugElement.query(By.directive(CategoryFormModal))
        .componentInstance as CategoryFormModal;

      buttonIn(section('st-categories'), 'הוסף קטגוריה')!.click();
      await settled();
      expect(modal.visible).toBeTrue();
      expect(modal.category).toBeNull();
      modal.saved.emit({ id: 4, name: 'נסיעות', isGlobal: false });
      await settled();
      expect(rowOf('נסיעות')).toBeDefined();

      await rowAction(office.name, 'שנה שם');
      expect(modal.category).toBe(office);
      modal.saved.emit({ ...office, name: 'משרד ראשי' });
      await settled();
      expect(rowOf('משרד ראשי')).toBeDefined();
      // The supplier row follows the new name.
      expect(section('st-suppliers').textContent).toContain('משרד ראשי');
      expect(toasts().map((t) => t.text)).toEqual(['הקטגוריה נוספה', 'שם הקטגוריה שונה']);
    });

    it('asks before deleting, and says how many suppliers lose their default', async () => {
      await loadAll();
      await rowAction(office.name, 'מחק');
      expect(openDialog()!.textContent).toContain('ספק אחד משתמש בה כקטגוריית ברירת מחדל');
      buttonIn(openDialog()!, 'ביטול')!.click();
      await settled();

      await rowAction(fuel.name, 'מחק');
      expect(openDialog()!.textContent).toContain(`הקטגוריה "${fuel.name}" תימחק`);
      expect(openDialog()!.textContent).not.toContain('ברירת מחדל');
      buttonIn(openDialog()!, 'ביטול')!.click();
      await settled();
      expect(categoryService.delete).not.toHaveBeenCalled();
    });

    it('deletes on confirm and clears it as the default of its suppliers', async () => {
      await loadAll();
      categoryService.delete.and.returnValue(of(undefined));
      await rowAction(office.name, 'מחק');
      buttonIn(openDialog()!, 'מחק קטגוריה')!.click();
      await settled();

      expect(categoryService.delete).toHaveBeenCalledOnceWith(1);
      expect(rowOf('משרד')).toBeUndefined();
      expect(section('st-suppliers').querySelector('tbody tr')!.textContent).toContain(
        'ללא קטגוריה',
      );
    });

    it("shows the server's message when the category is in use (409)", async () => {
      await loadAll();
      categoryService.delete.and.returnValue(
        failed(409, { message: 'הודעה מהשרת על שימוש' }) as Observable<void>,
      );
      await rowAction(office.name, 'מחק');
      buttonIn(openDialog()!, 'מחק קטגוריה')!.click();
      await settled();

      expect(rowOf('משרד')).toBeDefined();
      expect(toasts()).toContain(
        jasmine.objectContaining({ text: 'הודעה מהשרת על שימוש', tone: 'error' }),
      );
    });

    it('shows an inline error with a retry when the categories fail to load', async () => {
      categories$.error(new HttpErrorResponse({ status: 500 }));
      await settled();
      expect(pageState('st-categories')?.getAttribute('role')).toBe('alert');
      expect(pageState('st-categories')?.textContent).toContain('טעינת הקטגוריות נכשלה');
      expect(toast.show).not.toHaveBeenCalled();
    });
  });

  describe('delete account', () => {
    let http: HttpTestingController;
    const email = () =>
      el().ownerDocument.querySelector<HTMLInputElement>('#delete-confirm-email')!;
    const confirmButton = () => buttonIn(openDialog()!, 'מחק את החשבון לצמיתות')!;
    const type = async (value: string) => {
      email().value = value;
      email().dispatchEvent(new Event('input'));
      await settled();
    };

    beforeEach(async () => {
      http = TestBed.inject(HttpTestingController);
      await loadAll();
      buttonIn(section('st-delete-account'), 'מחק חשבון')!.click();
      await settled();
    });

    it('keeps the action disabled until the typed email matches', async () => {
      expect(confirmButton().disabled).toBeTrue();
      await type('someone@else.com');
      expect(confirmButton().disabled).toBeTrue();
      http.expectNone(() => true);
    });

    it('deletes with the typed email and signs out', async () => {
      await type(' USER@example.com ');
      expect(confirmButton().disabled).toBeFalse();
      confirmButton().click();
      await settled();

      const request = http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/account'));
      expect(request.request.body).toEqual({ email: 'USER@example.com' });
      request.flush(null, { status: 204, statusText: 'No Content' });
      await settled();
      expect(auth.logout).toHaveBeenCalled();
    });

    it('keeps the dialog open with the reason when the server refuses', async () => {
      await type('user@example.com');
      confirmButton().click();
      await settled();
      http
        .expectOne((r) => r.method === 'DELETE')
        .flush('Email confirmation does not match', { status: 400, statusText: 'Bad Request' });
      await settled();
      expect(openDialog()!.querySelector('.wf-modal-banner')?.textContent).toContain(
        'האימייל שהוקלד לא תואם לחשבון.',
      );
      expect(auth.logout).not.toHaveBeenCalled();
    });
  });

  it('a demo account shows a note instead of its email and ends with one plain confirmation', async () => {
    const http = TestBed.inject(HttpTestingController);
    profile$.next({ ...profile, isDemo: true });
    categories$.next([]);
    suppliers$.next([]);
    await settled();
    expect(section('st-profile').textContent).toContain('חשבון הדגמה · נמחק אוטומטית תוך 24 שעות');
    expect(section('st-profile').textContent).not.toContain('user@example.com');

    buttonIn(section('st-delete-account'), 'סיים את ההדגמה')!.click();
    await settled();
    expect(document.querySelector('#delete-confirm-email')).toBeNull();
    const confirm = buttonIn(openDialog()!, 'סיים את ההדגמה')!;
    expect(confirm.disabled).toBeFalse();
    confirm.click();
    await settled();

    const request = http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/account'));
    expect(request.request.body).toEqual({});
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settled();
    expect(auth.logout).toHaveBeenCalled();
  });

  describe('on a phone', () => {
    beforeEach(async () => {
      device.phone.set(true);
      device.desktop.set(false);
      await loadAll();
    });

    it('lists suppliers as two-line rows: name and ח.פ., the default category below', () => {
      expect(section('st-suppliers').querySelector('table')).toBeNull();
      const row = section('st-suppliers').querySelector('.st-row')!;
      expect(row.querySelector('.st-row-line')!.textContent).toContain(acme.name);
      expect(row.querySelector('.st-row-line')!.textContent).toContain('123456789');
      expect(row.querySelector('.st-row-sub')!.textContent).toContain('משרד');
    });

    it('opens edits and confirmations as bottom sheets, the dangerous action last', async () => {
      await rowAction(acme.name, 'ערוך');
      expect(openDialog()!.classList).toContain('wf-sheet');
      expect(openDialog()!.getAttribute('aria-label')).toBe('עריכת ספק');
      openDialog()!.close();
      await settled();

      await rowAction(acme.name, 'מחק');
      const sheet = openDialog()!;
      expect(sheet.classList).toContain('wf-sheet');
      const actions = Array.from(sheet.querySelectorAll('.confirm-sheet-actions button'));
      expect(actions.map((b) => b.textContent?.trim())).toEqual(['ביטול', 'מחק ספק']);
    });

    it('confirms account deletion in a sheet, by typing the email', async () => {
      buttonIn(section('st-delete-account'), 'מחק חשבון')!.click();
      await settled();
      const sheet = openDialog()!;
      expect(sheet.classList).toContain('wf-sheet');
      expect(sheet.querySelector('#delete-confirm-email')).not.toBeNull();
    });

    it('gives the row actions and section links a 44px target', () => {
      const trigger = section('st-suppliers').querySelector<HTMLElement>('.row-actions-trigger')!;
      expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expect(trigger.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    });
  });
});
