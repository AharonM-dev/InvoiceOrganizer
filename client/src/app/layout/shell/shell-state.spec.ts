import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { COPY } from '../../core/copy/he';
import { OcrNotificationService } from '../../shared/data-access/documents/ocr-notification.service';
import { CaptureService } from '../capture/capture.service';
import { ShellState, backOf, sectionOf } from './shell-state';

@Component({ template: '' })
class Blank {}

const WAITING = '/api/documents/waiting';
const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, status: 'to-review' }));

describe('ShellState', () => {
  let state: ShellState;
  let http: HttpTestingController;
  let router: Router;
  let ocrResult$: Subject<unknown>;
  let uploaded$: Subject<number>;
  let ocr: jasmine.SpyObj<Pick<OcrNotificationService, 'startConnection' | 'stopConnection'>>;

  beforeEach(async () => {
    ocrResult$ = new Subject();
    uploaded$ = new Subject();
    ocr = jasmine.createSpyObj('ocr', ['startConnection', 'stopConnection']);
    ocr.startConnection.and.resolveTo();
    ocr.stopConnection.and.resolveTo();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Blank }]),
        { provide: OcrNotificationService, useValue: { ...ocr, ocrResult$ } },
        { provide: CaptureService, useValue: { uploaded$ } },
        ShellState,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    state = TestBed.inject(ShellState);
    await router.navigateByUrl('/home');
  });

  afterEach(() => http.verify());

  const answer = (body: unknown[]) => http.expectOne(WAITING).flush(body);

  it('counts the waiting items of any status: 0, 1 and 12', () => {
    answer([]);
    expect(state.waiting()).toBe(0);

    state.refresh();
    answer(items(1));
    expect(state.waiting()).toBe(1);

    state.refresh();
    answer([...items(10), { id: 11, status: 'reading' }, { id: 12, status: 'failed' }]);
    expect(state.waiting()).toBe(12);
  });

  it('shares the items behind the count, and their load state, with home', () => {
    expect(state.waitingLoad()).toBe('loading');
    answer(items(2));
    expect(state.waitingLoad()).toBe('ready');
    expect(state.waitingItems().map((i) => i.id)).toEqual([1, 2]);

    state.refresh();
    http.expectOne(WAITING).flush('boom', { status: 500, statusText: 'Server Error' });
    expect(state.waitingLoad()).toBe('error');
    expect(state.waitingItems()).toEqual([]);

    // Home's "נסה שוב": loading again until the answer.
    state.refresh();
    expect(state.waitingLoad()).toBe('loading');
    answer(items(1));
    expect(state.waitingLoad()).toBe('ready');
    expect(state.waiting()).toBe(1);
  });

  it('an API error hides the count (null), without a message', () => {
    answer(items(3));
    state.refresh();
    http.expectOne(WAITING).flush('boom', { status: 500, statusText: 'Server Error' });
    expect(state.waiting()).toBeNull();
  });

  it('reads it again on navigation, after an upload and when OCR finishes', async () => {
    answer(items(1));
    await router.navigateByUrl('/invoices');
    answer(items(2));
    uploaded$.next(5);
    answer(items(3));
    ocrResult$.next({ documentId: 5, status: 'PendingValidation' });
    answer(items(2));
    expect(state.waiting()).toBe(2);
  });

  it('never joins the hub itself, and stops it with the shell', async () => {
    answer([{ id: 9, status: 'reading' }]);
    await router.navigateByUrl('/invoices');
    answer([{ id: 9, status: 'reading' }]);
    expect(ocr.startConnection).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    expect(ocr.stopConnection).toHaveBeenCalled();
  });

  it('follows the URL: section, the way back and the floating button', async () => {
    answer([]);
    expect(state.section()).toBe('home');
    expect(state.back()).toBeNull();
    expect(state.fabOnScreen()).toBeTrue();

    await router.navigateByUrl('/review/7?x=1');
    answer([]);
    expect(state.path()).toBe('/review/7');
    expect(state.back()).toEqual({ route: '/home', label: COPY.shell.backToHome });
    expect(state.fabOnScreen()).toBeFalse();
    expect(state.fabVisible()).toBeFalse();
  });

  it('a sheet covers the floating button', () => {
    answer([]);
    expect(state.fabVisible()).toBeTrue();
    state.captureSheetOpen.set(true);
    expect(state.fabVisible()).toBeFalse();
    state.captureSheetOpen.set(false);
    state.avatarSheetOpen.set(true);
    expect(state.fabVisible()).toBeFalse();
  });
});

describe('sectionOf / backOf', () => {
  it('maps each signed-in path to its tab', () => {
    expect(sectionOf('/home')).toBe('home');
    expect(sectionOf('/review/3')).toBe('home');
    expect(sectionOf('/invoices')).toBe('invoices');
    expect(sectionOf('/invoices/new')).toBe('invoices');
    expect(sectionOf('/invoices/12')).toBe('invoices');
    expect(sectionOf('/settings')).toBeNull();
    expect(sectionOf('/upload')).toBeNull();
  });

  it('leads back home from review, and to the list from a saved invoice or manual entry', () => {
    expect(backOf('/review/3')?.route).toBe('/home');
    expect(backOf('/invoices/12')).toEqual({
      route: '/invoices',
      label: COPY.shell.backToInvoices,
    });
    expect(backOf('/invoices/new')?.route).toBe('/invoices');
    expect(backOf('/invoices')).toBeNull();
    expect(backOf('/home')).toBeNull();
    expect(backOf('/settings')).toBeNull();
  });
});
