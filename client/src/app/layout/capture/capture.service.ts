import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse, HttpEventType, HttpResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import {
  Subject,
  catchError,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  map,
  of,
  skip,
  takeUntil,
  timeout,
} from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { COPY } from '../../core/copy/he';
import { UploadResponse, UploadService } from '../../shared/data-access/documents/upload.service';
import {
  OcrNotification,
  OcrNotificationService,
} from '../../shared/data-access/documents/ocr-notification.service';
import { ToastService } from '../../shared/ui/toast/toast.service';

/** The file types and size the server accepts (UploadController). */
export const CAPTURE_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.tiff'] as const;
export const CAPTURE_MAX_MB = 10;
/** `accept` of the file picker. */
export const CAPTURE_ACCEPT = CAPTURE_EXTENSIONS.join(',');
/** How long an upload's toast waits for the document to be read before it shows without "פתח". */
export const CAPTURE_READ_TIMEOUT_MS = 60_000;

/**
 * The global capture action (spec §4.4): files picked anywhere in the app upload at once.
 * In layout/, with the capture button and the floating button, whose file inputs use it.
 *
 * Each file gets the client checks (type, 10 MB) and goes through UploadService, one at a time;
 * a rejected or failed file shows why. The OCR hub connects first, so no OcrFinished for these
 * documents is missed.
 *
 * The toast "הועלתה · פתח" waits for the document's OcrFinished: review answers 409 and locks
 * while a document is still being read, so "פתח" is only offered once there is a draft. A failed
 * read shows an error instead. Without the hub, or after CAPTURE_READ_TIMEOUT_MS, the toast shows
 * without "פתח"; the waiting count on בית still leads to the document. The next upload doesn't
 * wait for this.
 */
@Injectable({ providedIn: 'root' })
export class CaptureService {
  private readonly uploadService = inject(UploadService);
  private readonly ocr = inject(OcrNotificationService);
  private readonly toasts = inject(ToastService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  private readonly uploadedSubject = new Subject<number>();
  /** The id of each document uploaded through here. */
  readonly uploaded$ = this.uploadedSubject.asObservable();

  /** Every OcrFinished seen, so a result that comes before its upload's response isn't lost. */
  private readonly results = new Map<number, OcrNotification>();

  /**
   * Counts changes of the signed-in user. Work started before one (an upload, an announcement
   * waiting for its read) compares its count after each wait and stops, so the next user on this
   * tab never sees the last user's files, and their queued files aren't sent with the next token.
   */
  private session = 0;
  private readonly userChanged = new Subject<void>();

  constructor() {
    this.ocr.ocrResult$
      .pipe(takeUntilDestroyed())
      .subscribe((result) => this.results.set(result.documentId, result));
    // Every sign-out goes through AuthService.logout() (the avatar menu, account deletion, a 401),
    // which sets the user to null; signing in as someone else changes the id too.
    this.auth.currentUser$
      .pipe(
        map((user) => user?.id ?? null),
        distinctUntilChanged(),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.reset());
  }

  /** The user changed: drop pending announcements, the results seen so far and every toast. */
  private reset(): void {
    this.session++;
    this.results.clear();
    this.toasts.clear();
    this.userChanged.next();
  }

  /** Why a file can't be uploaded, or null when it can. */
  validate(file: File): string | null {
    const ext = '.' + (file.name.split('.').pop() ?? '').toLowerCase();
    if (!(CAPTURE_EXTENSIONS as readonly string[]).includes(ext)) {
      return COPY.capture.typeNotAllowed(ext);
    }
    if (file.size > CAPTURE_MAX_MB * 1024 * 1024) {
      return COPY.capture.tooLarge(file.name, CAPTURE_MAX_MB);
    }
    return null;
  }

  /** Checks and uploads the files, one after the other; resolves when all are done. */
  async uploadFiles(files: readonly File[]): Promise<void> {
    const valid: File[] = [];
    for (const file of files) {
      const error = this.validate(file);
      if (error) this.toasts.show({ text: error, tone: 'error' });
      else valid.push(file);
    }
    if (valid.length === 0) return;
    const session = this.session;

    // Uploads work without live updates; the service logs a hub error.
    const live = await this.ocr.startConnection().then(
      () => true,
      () => false,
    );

    for (const file of valid) {
      if (session !== this.session) return;
      await this.uploadOne(file, live, session);
    }
  }

  private async uploadOne(file: File, live: boolean, session: number): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.uploadService
          .upload(file)
          .pipe(
            filter((e): e is HttpResponse<UploadResponse> => e.type === HttpEventType.Response),
          ),
      );
      if (session !== this.session) return;
      const body = response.body;
      if (!body) throw new Error('Upload response had no body');
      const documentId: number = body.uploadedDocumentId;
      this.uploadedSubject.next(documentId);
      void this.announce(file.name, documentId, live, session);
    } catch (err) {
      // A 401 has already signed out (auth.interceptor), so the session check below would hide
      // why. Say so, without the file name: the next sign-in clears the toast (reset()).
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.toasts.show({ text: COPY.capture.errors.sessionExpired, tone: 'error' });
        return;
      }
      if (session !== this.session) return;
      this.toasts.show({ text: uploadErrorMessage(err), detail: file.name, tone: 'error' });
    }
  }

  /** The upload's toast, once the document is read (see the class comment). */
  private async announce(
    name: string,
    documentId: number,
    live: boolean,
    session: number,
  ): Promise<void> {
    const result = live ? await this.whenRead(documentId) : null;
    if (session !== this.session) return;
    if (result?.status === 'Failed') {
      this.toasts.show({ text: COPY.capture.errors.readFailed, detail: name, tone: 'error' });
      return;
    }
    this.toasts.show({
      text: COPY.capture.uploaded,
      detail: name,
      action: result
        ? {
            label: COPY.capture.open,
            run: () => this.router.navigate(['/review', documentId]),
          }
        : undefined,
    });
  }

  /** The document's OcrFinished, or null when none comes in time or the user changes first. */
  private whenRead(documentId: number): Promise<OcrNotification | null> {
    const known = this.results.get(documentId);
    if (known) return Promise.resolve(known);
    return firstValueFrom(
      this.ocr.ocrResult$.pipe(
        filter((result) => result.documentId === documentId),
        timeout(CAPTURE_READ_TIMEOUT_MS),
        catchError(() => of(null)),
        takeUntil(this.userChanged),
      ),
      { defaultValue: null },
    );
  }
}

/** The wording for a failed upload, by HTTP status. */
export function uploadErrorMessage(err: unknown): string {
  const status = err instanceof HttpErrorResponse ? err.status : -1;
  const errors = COPY.capture.errors;
  if (status === 0) return COPY.errors.network;
  if (status === 401) return errors.sessionExpired;
  if (status === 413) return errors.tooLarge;
  if (status === 400) {
    const body = err instanceof HttpErrorResponse && typeof err.error === 'string' ? err.error : '';
    if (body.startsWith('File type not allowed')) return errors.typeNotAllowed;
    if (body.startsWith('File size exceeds')) return errors.tooLarge;
    if (body.startsWith('File is empty')) return errors.empty;
    return errors.invalid;
  }
  return errors.failed;
}
