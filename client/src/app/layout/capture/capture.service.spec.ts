import {
  HttpClient,
  HttpErrorResponse,
  HttpEventType,
  HttpResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService } from '../../core/auth/auth.service';
import { COPY } from '../../core/copy/he';
import { environment } from '../../../environments/environment';
import {
  OcrNotification,
  OcrNotificationService,
} from '../../features/upload/data-access/ocr-notification.service';
import { UploadService } from '../../features/upload/data-access/upload.service';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { CaptureService, uploadErrorMessage } from './capture.service';

const file = (name: string, bytes = 10) => new File([new Uint8Array(bytes)], name);
/** Lets the promise chains after an OcrFinished run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('CaptureService', () => {
  let service: CaptureService;
  let toasts: ToastService;
  let upload: jasmine.Spy<(f: File) => Observable<unknown>>;
  let startConnection: jasmine.Spy;
  let navigate: jasmine.Spy;
  let nextId: number;
  let ocrResult$: Subject<OcrNotification>;
  let currentUser$: BehaviorSubject<{ id: string } | null>;
  const signOut = () => currentUser$.next(null);
  const read = async (...ids: number[]) => {
    for (const documentId of ids) ocrResult$.next({ documentId, status: 'PendingValidation' });
    await settle();
  };

  const uploaded = (id: number) =>
    of(
      { type: HttpEventType.Sent },
      new HttpResponse({ status: 200, body: { uploadedDocumentId: id } }),
    );

  beforeEach(() => {
    nextId = 100;
    upload = jasmine.createSpy('upload').and.callFake(() => uploaded(++nextId));
    startConnection = jasmine.createSpy('startConnection').and.resolveTo();
    navigate = jasmine.createSpy('navigate').and.resolveTo(true);
    ocrResult$ = new Subject();
    currentUser$ = new BehaviorSubject<{ id: string } | null>({ id: 'a' });
    TestBed.configureTestingModule({
      providers: [
        { provide: UploadService, useValue: { upload } },
        { provide: OcrNotificationService, useValue: { startConnection, ocrResult$ } },
        { provide: Router, useValue: { navigate } },
        { provide: AuthService, useValue: { currentUser$ } },
      ],
    });
    service = TestBed.inject(CaptureService);
    toasts = TestBed.inject(ToastService);
  });

  afterEach(() => toasts.toasts().forEach((t) => toasts.dismiss(t.id)));

  it('uploads 3 files one after the other and shows 3 toasts that open each for review', async () => {
    const ids: number[] = [];
    service.uploaded$.subscribe((id) => ids.push(id));

    await service.uploadFiles([file('a.pdf'), file('b.JPG'), file('c.tiff')]);

    expect(upload.calls.allArgs().map(([f]) => f.name)).toEqual(['a.pdf', 'b.JPG', 'c.tiff']);
    expect(ids).toEqual([101, 102, 103]);
    // Review locks while a document is still being read: no toast until each one is read.
    expect(toasts.toasts()).toEqual([]);
    await read(101, 102, 103);
    const shown = toasts.toasts();
    expect(shown.map((t) => [t.text, t.detail, t.tone])).toEqual([
      [COPY.capture.uploaded, 'a.pdf', 'info'],
      [COPY.capture.uploaded, 'b.JPG', 'info'],
      [COPY.capture.uploaded, 'c.tiff', 'info'],
    ]);
    expect(shown[1].action?.label).toBe(COPY.capture.open);
    toasts.act(shown[1].id);
    expect(navigate).toHaveBeenCalledOnceWith(['/review', 102]);
  });

  it('connects the OCR hub before the first upload, and uploads even when it fails', async () => {
    startConnection.and.rejectWith(new Error('hub down'));
    await service.uploadFiles([file('a.pdf')]);
    await settle();
    expect(startConnection).toHaveBeenCalledBefore(upload);
    expect(upload).toHaveBeenCalledTimes(1);
    // Without the hub there is no telling when it's read: the toast comes without "פתח".
    expect(toasts.toasts().map((t) => [t.text, t.detail, !!t.action])).toEqual([
      [COPY.capture.uploaded, 'a.pdf', false],
    ]);
  });

  it('a result that comes before the upload response still counts', async () => {
    upload.and.callFake(() => {
      ocrResult$.next({ documentId: 5, status: 'PendingValidation' });
      return uploaded(5);
    });
    await service.uploadFiles([file('a.pdf')]);
    await settle();
    expect(toasts.toasts().map((t) => t.action?.label)).toEqual([COPY.capture.open]);
  });

  it('a failed read shows an error instead of "פתח"', async () => {
    await service.uploadFiles([file('a.pdf')]);
    ocrResult$.next({ documentId: 101, status: 'Failed', processingError: 'x' });
    await settle();
    expect(toasts.toasts().map((t) => [t.text, t.detail, t.tone, !!t.action])).toEqual([
      [COPY.capture.errors.readFailed, 'a.pdf', 'error', false],
    ]);
  });

  it('rejects a 15 MB file and a .docx with the reason, and uploads the rest', async () => {
    await service.uploadFiles([
      file('big.pdf', 15 * 1024 * 1024),
      file('notes.docx'),
      file('ok.png'),
    ]);
    await read(101);

    expect(upload.calls.allArgs().map(([f]) => f.name)).toEqual(['ok.png']);
    expect(toasts.toasts().map((t) => [t.text, t.tone])).toEqual([
      [COPY.capture.tooLarge('big.pdf', 10), 'error'],
      [COPY.capture.typeNotAllowed('.docx'), 'error'],
      [COPY.capture.uploaded, 'info'],
    ]);
  });

  it('nothing valid: no upload and no hub connection', async () => {
    await service.uploadFiles([file('notes.docx')]);
    expect(upload).not.toHaveBeenCalled();
    expect(startConnection).not.toHaveBeenCalled();
  });

  it('a network error shows why, and the next file still uploads', async () => {
    upload.and.returnValues(
      throwError(() => new HttpErrorResponse({ status: 0 })),
      uploaded(7),
    );
    await service.uploadFiles([file('a.pdf'), file('b.pdf')]);
    await read(7);

    expect(toasts.toasts().map((t) => [t.text, t.detail, t.tone, !!t.action])).toEqual([
      [COPY.errors.network, 'a.pdf', 'error', false],
      [COPY.capture.uploaded, 'b.pdf', 'info', true],
    ]);
  });

  describe('sign-out (another user may sign in on this tab next)', () => {
    it('the same user again (a profile refresh) changes nothing', async () => {
      await service.uploadFiles([file('a.pdf')]);
      currentUser$.next({ id: 'a' });
      await read(101);
      expect(toasts.toasts().map((t) => t.detail)).toEqual(['a.pdf']);
    });

    it('signing in as someone else without signing out clears it too', async () => {
      await service.uploadFiles([file('a.pdf')]);
      currentUser$.next({ id: 'b' });
      await read(101);
      expect(toasts.toasts()).toEqual([]);
    });

    it('an announcement waiting for its read never shows', async () => {
      await service.uploadFiles([file('a.pdf')]);
      signOut();
      await read(101);
      expect(toasts.toasts()).toEqual([]);
    });

    it('closes the toasts showing, "פתח" included', async () => {
      await service.uploadFiles([file('notes.docx'), file('a.pdf')]);
      await read(101);
      expect(toasts.toasts().length).toBe(2);
      signOut();
      expect(toasts.toasts()).toEqual([]);
    });

    it('forgets the results seen: an old read does not count for a later upload', async () => {
      ocrResult$.next({ documentId: 101, status: 'PendingValidation' });
      signOut();
      nextId = 100;
      await service.uploadFiles([file('b.pdf')]);
      await settle();
      expect(toasts.toasts()).toEqual([]);
    });

    it('stops the files still queued, and says nothing of the one in flight', async () => {
      const inFlight = new Subject<unknown>();
      upload.and.returnValue(inFlight);
      const done = service.uploadFiles([file('a.pdf'), file('b.pdf')]);
      await settle();
      signOut();
      inFlight.next(new HttpResponse({ status: 200, body: { uploadedDocumentId: 9 } }));
      inFlight.complete();
      await done;
      await read(9);

      expect(upload).toHaveBeenCalledTimes(1);
      expect(toasts.toasts()).toEqual([]);
    });

    it("the next user's upload announces as usual", async () => {
      await service.uploadFiles([file('a.pdf')]);
      signOut();
      await service.uploadFiles([file('b.pdf')]);
      await read(101, 102);
      expect(toasts.toasts().map((t) => [t.detail, t.action?.label])).toEqual([
        ['b.pdf', COPY.capture.open],
      ]);
    });
  });

  it('words server errors as the upload page does', () => {
    const err = (status: number, error: unknown = null) => new HttpErrorResponse({ status, error });
    const e = COPY.capture.errors;
    expect(uploadErrorMessage(err(401))).toBe(e.sessionExpired);
    expect(uploadErrorMessage(err(413))).toBe(e.tooLarge);
    expect(uploadErrorMessage(err(400, 'File type not allowed: .exe'))).toBe(e.typeNotAllowed);
    expect(uploadErrorMessage(err(400, 'File size exceeds the limit'))).toBe(e.tooLarge);
    expect(uploadErrorMessage(err(400, 'File is empty'))).toBe(e.empty);
    expect(uploadErrorMessage(err(400, { title: 'x' }))).toBe(e.invalid);
    expect(uploadErrorMessage(err(500))).toBe(e.failed);
  });
});

/** The real AuthService and interceptor: a 401 on any request signs out and clears capture too. */
describe('CaptureService and a 401 sign-out', () => {
  let service: CaptureService;
  let toasts: ToastService;
  let http: HttpClient;
  let backend: HttpTestingController;
  let ocrResult$: Subject<OcrNotification>;

  beforeEach(() => {
    localStorage.setItem('user', JSON.stringify({ id: 'a', email: 'a@x.test', token: 't' }));
    ocrResult$ = new Subject<OcrNotification>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        {
          provide: OcrNotificationService,
          useValue: { startConnection: () => Promise.resolve(), ocrResult$ },
        },
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
      ],
    });
    service = TestBed.inject(CaptureService);
    toasts = TestBed.inject(ToastService);
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify();
    toasts.clear();
    localStorage.removeItem('user');
  });

  it('clears the toasts and the pending announcement', async () => {
    const done = service.uploadFiles([file('notes.docx'), file('a.pdf')]);
    await settle();
    backend.expectOne(`${environment.apiUrl}/upload`).flush({ uploadedDocumentId: 3 });
    await done;
    expect(toasts.toasts().length).toBe(1);

    http.get(`${environment.apiUrl}/periods`).subscribe({ error: () => undefined });
    backend.expectOne(`${environment.apiUrl}/periods`).flush(null, {
      status: 401,
      statusText: 'Unauthorized',
    });
    expect(toasts.toasts()).toEqual([]);

    ocrResult$.next({ documentId: 3, status: 'PendingValidation' });
    await settle();
    expect(toasts.toasts()).toEqual([]);
  });

  it('a 401 on the upload itself says the session expired, without the file name', async () => {
    const done = service.uploadFiles([file('a.pdf'), file('b.pdf')]);
    await settle();
    backend.expectOne(`${environment.apiUrl}/upload`).flush(null, {
      status: 401,
      statusText: 'Unauthorized',
    });
    await done;

    // Signed out by the interceptor: the queued b.pdf isn't sent (backend.verify in afterEach).
    expect(toasts.toasts().map((t) => [t.text, t.detail, t.tone])).toEqual([
      [COPY.capture.errors.sessionExpired, undefined, 'error'],
    ]);
  });
});
