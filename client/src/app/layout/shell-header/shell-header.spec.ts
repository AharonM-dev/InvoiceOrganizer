import { Component, computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { COPY } from '../../core/copy/he';
import { OcrNotificationService } from '../../shared/data-access/documents/ocr-notification.service';
import { Device } from '../shell/device';
import { ShellState } from '../shell/shell-state';
import { ShellHeader } from './shell-header';

@Component({ template: '' })
class Blank {}

/** A device whose width class and pointer the test sets. */
class FakeDevice {
  readonly phone = signal(false);
  readonly desktop = signal(true);
  readonly coarse = signal(false);
  readonly camera = signal(true);
  readonly pickerFirst = computed(() => this.desktop() && !this.coarse());
  readonly canTakePhoto = computed(() => this.coarse() && this.camera());
}

const LONG_EMAIL = 'a.very.long.address.for.testing@invoiceorganizer.test';

describe('ShellHeader (app-shell-header)', () => {
  let fixture: ComponentFixture<ShellHeader>;
  let http: HttpTestingController;
  let router: Router;
  let device: FakeDevice;
  let logout: jasmine.Spy;
  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement = HTMLElement>(s: string) => el().querySelector(s) as T;
  const qa = (s: string) => Array.from(el().querySelectorAll<HTMLElement>(s));
  const tab = (name: string) => qa('.shell-tab').find((t) => t.textContent!.includes(name))!;
  const answerWaiting = (n: number) =>
    http
      .expectOne('/api/documents/waiting')
      .flush(Array.from({ length: n }, (_, i) => ({ id: i, status: 'to-review' })));

  beforeEach(async () => {
    device = new FakeDevice();
    logout = jasmine.createSpy('logout');
    const ocr = {
      startConnection: () => Promise.resolve(),
      stopConnection: () => Promise.resolve(),
      ocrResult$: new Subject(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Blank }]),
        { provide: Device, useValue: device },
        { provide: OcrNotificationService, useValue: ocr },
        {
          provide: AuthService,
          useValue: {
            currentUser$: new BehaviorSubject({ username: 'דנה', email: LONG_EMAIL }),
            logout,
          },
        },
        ShellState,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(ShellHeader);
    document.body.appendChild(el());
    await router.navigateByUrl('/home');
    await fixture.whenStable();
  });

  afterEach(() => {
    el().remove();
    http.verify();
  });

  async function waiting(n: number): Promise<void> {
    answerWaiting(n);
    await fixture.whenStable();
  }

  it('shows the waiting count as text beside בית: hidden at 0, "1 מחכה", "12 מחכות"', async () => {
    await waiting(0);
    expect(q('.shell-tab-count')).toBeNull();

    TestBed.inject(ShellState).refresh();
    await waiting(1);
    expect(q('.shell-tab-count').textContent!.trim()).toBe('1 מחכה');

    TestBed.inject(ShellState).refresh();
    await waiting(12);
    expect(q('.shell-tab-count').textContent!.trim()).toBe('12 מחכות');
    expect(tab(COPY.shell.home).textContent).toContain(COPY.shell.waiting(12));
  });

  it('hides the count when the API fails, with no message', async () => {
    await waiting(2);
    TestBed.inject(ShellState).refresh();
    http.expectOne('/api/documents/waiting').flush(null, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    expect(q('.shell-tab-count')).toBeNull();
    expect(el().textContent).not.toContain('שגיאה');
  });

  it('marks the current tab with aria-current="page", and "true" inside its section', async () => {
    await waiting(0);
    expect(tab(COPY.shell.home).getAttribute('aria-current')).toBe('page');
    expect(tab(COPY.shell.invoices).hasAttribute('aria-current')).toBeFalse();

    await router.navigateByUrl('/invoices/12');
    await waiting(0);
    expect(tab(COPY.shell.home).hasAttribute('aria-current')).toBeFalse();
    expect(tab(COPY.shell.invoices).getAttribute('aria-current')).toBe('true');

    await router.navigateByUrl('/invoices');
    await waiting(0);
    expect(tab(COPY.shell.invoices).getAttribute('aria-current')).toBe('page');
  });

  it('runs the focus order brand → tabs → capture → avatar', async () => {
    await waiting(0);
    const stops = qa('a[href], button:not([tabindex="-1"])').filter(
      (e) => !e.closest('[hidden]') && !e.closest('dialog'),
    );
    expect(stops.map((e) => e.className.split(' ').find((c) => /^(shell|cap)-/.test(c)))).toEqual([
      'shell-brand',
      'shell-tab',
      'shell-tab',
      'cap-main',
      'cap-arrow',
      'shell-avatar',
    ]);
  });

  it('desktop with a mouse: no "צלם" in the capture menu; with touch and a camera, it is first', async () => {
    await waiting(0);
    const capture = () =>
      qa('app-capture-button [role="menuitem"]').map((i) => i.textContent!.trim());
    expect(capture()).toEqual([COPY.capture.pickFiles, COPY.capture.manual]);
    expect(q('.cap-arrow')).not.toBeNull();

    device.coarse.set(true);
    await fixture.whenStable();
    expect(capture()).toEqual([COPY.capture.photo, COPY.capture.pickFiles, COPY.capture.manual]);
    // With touch the button opens the menu, so there is no arrow.
    expect(q('.cap-arrow')).toBeNull();
    expect(q('.cap-main').getAttribute('aria-haspopup')).toBe('menu');
  });

  it('the avatar opens a menu with the name, the email, הגדרות and יציאה', async () => {
    await waiting(0);
    const avatar = q<HTMLButtonElement>('.shell-avatar');
    expect(avatar.textContent!.trim()).toBe('ד');
    expect(avatar.getAttribute('aria-label')).toBe(COPY.shell.accountMenu);

    avatar.click();
    await fixture.whenStable();
    const panel = q('.shell-account .wf-menu-panel');
    expect(panel.hidden).toBeFalse();
    expect(avatar.getAttribute('aria-expanded')).toBe('true');
    expect(panel.querySelector('.shell-who-email')!.textContent).toBe(LONG_EMAIL);
    const items = Array.from(panel.querySelectorAll('[role="menuitem"]'));
    expect(items.map((i) => i.textContent!.trim())).toEqual([
      COPY.shell.settings,
      COPY.shell.logout,
    ]);
    (items[1] as HTMLElement).click();
    expect(logout).toHaveBeenCalled();
  });

  it('a demo account shows "חשבון הדגמה" in the menu, not its generated email (D-30, jj)', async () => {
    await waiting(0);
    const demoEmail = 'demo-0123456789abcdef0123456789abcdef@demo.invalid';
    const user$ = TestBed.inject(AuthService).currentUser$ as BehaviorSubject<unknown>;
    user$.next({ username: 'משתמש הדגמה', email: demoEmail, isDemo: true });
    q<HTMLButtonElement>('.shell-avatar').click();
    await fixture.whenStable();
    const panel = q('.shell-account .wf-menu-panel');
    expect(panel.querySelector('.shell-who-demo')!.textContent).toBe(COPY.shell.demoAccount);
    expect(panel.querySelector('.shell-who-email')).toBeNull();
    expect(el().textContent).not.toContain(demoEmail);
  });

  it('a long email ends with an ellipsis inside the menu', async () => {
    await waiting(0);
    q<HTMLButtonElement>('.shell-avatar').click();
    await fixture.whenStable();
    const email = q('.shell-account .shell-who-email');
    const style = getComputedStyle(email);
    expect(style.textOverflow).toBe('ellipsis');
    expect(style.whiteSpace).toBe('nowrap');
    expect(email.scrollWidth).toBeGreaterThan(email.clientWidth);
    expect(q('.shell-account .wf-menu-panel').getBoundingClientRect().width).toBeLessThanOrEqual(
      320,
    );
  });

  it('on a phone the avatar opens a sheet instead', async () => {
    await waiting(0);
    device.phone.set(true);
    device.desktop.set(false);
    await fixture.whenStable();
    const avatar = q<HTMLButtonElement>('.shell-avatar');
    expect(avatar.getAttribute('aria-haspopup')).toBe('dialog');
    avatar.click();
    await fixture.whenStable();
    const sheet = q<HTMLDialogElement>('dialog.wf-sheet');
    expect(sheet.open).toBeTrue();
    expect(sheet.textContent).toContain(COPY.shell.settings);
    expect(q('.shell-account .wf-menu-panel').hidden).toBeTrue();
    sheet.close();
  });

  it('on an invoice the bar carries the way back', async () => {
    await waiting(0);
    await router.navigateByUrl('/review/3');
    await waiting(0);
    const back = q('.shell-back');
    expect(back.getAttribute('aria-label')).toBe(COPY.shell.backToHome);
    expect(back.getAttribute('href')).toBe('/home');
    expect(q('.shell-bar').classList).toContain('on-invoice');
  });
});
