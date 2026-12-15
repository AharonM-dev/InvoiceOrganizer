import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { NavigationEnd, Router } from '@angular/router';
import { Subject, catchError, filter, merge, of, switchMap } from 'rxjs';
import { COPY } from '../../core/copy/he';
import { environment } from '../../../environments/environment';
import { OcrNotificationService } from '../../features/upload/data-access/ocr-notification.service';
import { CaptureService } from '../capture/capture.service';
import { Device } from './device';

export type ShellSection = 'home' | 'invoices';

/** Where the way back from an invoice leads (spec §3). */
export interface ShellBack {
  route: string;
  label: string;
}

/** A row of GET /api/documents/waiting (server: DTOs/Documents/WaitingItemDto); only its count is read here. */
interface WaitingItem {
  id: number;
  status: 'reading' | 'to-review' | 'failed';
}

/**
 * State of the signed-in shell, shared by the top bar, the capture button and the main layout.
 * Provided by MainLayout, so it lives as long as the user is in the app.
 *
 * - Which tab is current, and the way back on an invoice screen, from the URL.
 * - The waiting count beside בית: the number of items of GET /api/documents/waiting, of any
 *   status. Read again on every navigation, after an upload and when the OCR hub reports
 *   `OcrFinished`. null (hidden) until it loads and whenever the call fails, with no message.
 *   The shell never joins the hub itself: an upload does (the capture service, like the
 *   upload page), so a page that uploads nothing opens no socket. Until then, and after the
 *   upload page stops the hub, the count still follows every navigation.
 * - Whether the phone's floating capture button shows.
 */
@Injectable()
export class ShellState {
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly ocr = inject(OcrNotificationService);
  private readonly capture = inject(CaptureService);
  private readonly device = inject(Device);

  /** The current URL's path, without query or fragment. */
  readonly path = signal(stripQuery(this.router.url));

  readonly section = computed<ShellSection | null>(() => sectionOf(this.path()));
  readonly back = computed<ShellBack | null>(() => backOf(this.path()));

  private readonly waitingCount = signal<number | null>(null);
  /** null while unknown or after an error; the tab hides 0 too. */
  readonly waiting = this.waitingCount.asReadonly();

  /** Open sheets that cover the floating button (the avatar's and the capture one). */
  readonly avatarSheetOpen = signal(false);
  readonly captureSheetOpen = signal(false);
  /** A text field has focus (on a touch device, the keyboard is up). */
  private readonly typing = signal(false);

  /** The floating button has a place on this screen: not on an invoice (spec §4.4). */
  readonly fabOnScreen = computed(() => this.back() === null);
  /** ... and isn't covered by a sheet or the keyboard right now. */
  readonly fabVisible = computed(
    () =>
      this.fabOnScreen() &&
      !this.avatarSheetOpen() &&
      !this.captureSheetOpen() &&
      !(this.typing() && this.device.coarse()),
  );

  private readonly refresh$ = new Subject<void>();

  constructor() {
    const destroyRef = inject(DestroyRef);

    this.refresh$
      .pipe(
        switchMap(() =>
          this.http
            .get<WaitingItem[]>(`${environment.apiUrl}/documents/waiting`)
            .pipe(catchError(() => of(null))),
        ),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe((items) => this.waitingCount.set(items ? items.length : null));

    const navigated$ = this.router.events.pipe(filter((e) => e instanceof NavigationEnd));
    navigated$
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe((e) => this.path.set(stripQuery(e.urlAfterRedirects)));

    merge(navigated$, this.capture.uploaded$, this.ocr.ocrResult$)
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.refresh());

    destroyRef.onDestroy(() => this.ocr.stopConnection());
  }

  refresh(): void {
    this.refresh$.next();
  }

  /** Called on focusin / focusout anywhere in the document. */
  onFocusChange(target: EventTarget | null, focused: boolean): void {
    this.typing.set(focused && isTextEntry(target));
  }
}

function stripQuery(url: string): string {
  return url.split(/[?#]/)[0];
}

export function sectionOf(path: string): ShellSection | null {
  if (path === '/home' || path.startsWith('/review/')) return 'home';
  if (path === '/invoices' || path.startsWith('/invoices/')) return 'invoices';
  return null;
}

/** On an invoice: review goes back home, a saved invoice and manual entry back to the list. */
export function backOf(path: string): ShellBack | null {
  if (/^\/review\/[^/]+$/.test(path)) return { route: '/home', label: COPY.shell.backToHome };
  if (/^\/invoices\/[^/]+$/.test(path)) {
    return { route: '/invoices', label: COPY.shell.backToInvoices };
  }
  return null;
}

const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** A field that brings up the on-screen keyboard. */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return target.isContentEditable;
}
