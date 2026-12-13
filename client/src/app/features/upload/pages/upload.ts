import { Component, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { HttpErrorResponse, HttpEvent, HttpEventType } from '@angular/common/http';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { FileUpload } from '../../../shared/components/file-upload/file-upload';
import { UploadService } from '../data-access/upload.service';
import { OcrNotification, OcrNotificationService } from '../data-access/ocr-notification.service';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';
import { PageState } from '../../../shared/ui/page-state/page-state';
import { DocumentService } from '../../../shared/data-access/documents/document.service';
import { DocumentListItem } from '../../../shared/data-access/documents/document.model';
import { parseHttpError } from '../../review/data-access/problem-details';
import { Alert } from '../../../shared/ui/alert/alert';

type RowStatus = 'pending' | 'uploading' | 'processing' | 'PendingValidation' | 'error';

/** A file uploaded in this visit to the page. */
interface UploadRow {
  /** Stable key for the template and for updates. */
  key: number;
  /** Null for a document retried from the panel (uploaded in an earlier visit). */
  file: File | null;
  fileIcon: string;
  fileIconColor: string;
  documentId?: number;
  progress: number;
  status: RowStatus;
  message?: string;
  /** 'upload': the HTTP upload failed (retry re-sends the file); 'ocr': extraction failed (retry on the server). */
  failure?: 'upload' | 'ocr';
}

/** Statuses shown in the "awaiting review / failed" panel. */
const PANEL_STATUSES = ['PendingValidation', 'Failed'] as const;

@Component({
  selector: 'app-upload',
  standalone: true,
  imports: [CommonModule, DatePipe, FileUpload, TopBarComponent, ConfirmDialog, Alert, PageState],
  templateUrl: './upload.html',
  styleUrl: './upload.css',
})
export class Upload implements OnInit, OnDestroy {
  @ViewChild(FileUpload) fileUploadComponent!: FileUpload;

  private uploadService = inject(UploadService);
  private ocrNotification = inject(OcrNotificationService);
  private documentService = inject(DocumentService);
  private router = inject(Router);

  readonly files = signal<File[]>([]);
  readonly rows = signal<UploadRow[]>([]);
  readonly isUploading = signal(false);
  readonly validationErrors = signal<string[]>([]);

  /** Documents awaiting review or failed, from earlier visits (rows of this visit are listed above). */
  readonly pendingDocs = signal<DocumentListItem[]>([]);
  readonly pendingLoading = signal(true);
  readonly pendingError = signal<string | null>(null);
  readonly panelDocs = computed(() => {
    const shown = new Set(
      this.rows()
        .map((r) => r.documentId)
        .filter((id) => id != null),
    );
    return this.pendingDocs().filter((d) => !shown.has(d.id));
  });

  /** Document ids with a retry / reject request in flight. */
  readonly busyIds = signal<ReadonlySet<number>>(new Set());
  readonly pendingReject = signal<number | null>(null);
  readonly actionError = signal<string | null>(null);

  private nextKey = 1;
  private signalRSubscription?: Subscription;
  // Notifications that arrived before their upload's HTTP response, keyed by documentId.
  private earlyNotifications = new Map<number, OcrNotification>();

  ngOnInit() {
    this.signalRSubscription = this.ocrNotification.ocrResult$.subscribe((result) => {
      const row = this.rows().find((r) => r.documentId === result.documentId);
      if (row) {
        this.applyNotification(row.key, result);
      } else {
        this.earlyNotifications.set(result.documentId, result);
      }
      // A retried document from the panel finished (or a document from another tab).
      this.loadPending();
    });
    // Errors are logged by the service; uploads still work without live updates.
    this.ocrNotification.startConnection().catch(() => undefined);
    this.loadPending();
  }

  ngOnDestroy() {
    this.signalRSubscription?.unsubscribe();
    this.earlyNotifications.clear();
    this.ocrNotification.stopConnection();
  }

  // ---- Upload ---------------------------------------------------------------------------------

  onFilesSelected(files: File[]) {
    this.files.set(files);
    if (files.length === 0) return;
    this.rows.set(files.map((file) => this.newRow(file)));
  }

  onValidationError(msg: string) {
    this.validationErrors.update((list) => [...list, msg]);
    // Auto-dismiss after 5 seconds
    setTimeout(() => this.validationErrors.update((list) => list.filter((e) => e !== msg)), 5000);
  }

  dismissError(index: number) {
    this.validationErrors.update((list) => list.filter((_, i) => i !== index));
  }

  async onUpload() {
    const files = this.files();
    if (files.length === 0) return;

    this.isUploading.set(true);

    // Connect to the notifications hub before uploading, so no OcrFinished is missed.
    // If the hub is unavailable, upload anyway.
    await this.ocrNotification.startConnection().catch(() => undefined);

    for (const row of this.rows()) {
      if (row.status === 'pending') await this.uploadRow(row.key);
    }

    this.isUploading.set(false);
    this.files.set([]);
    this.fileUploadComponent?.clearFiles();
  }

  /** Retry for a row of this visit: re-send the file, or re-run extraction on the server. */
  retryRow(row: UploadRow) {
    if (row.failure === 'upload') {
      this.uploadRow(row.key);
    } else if (row.documentId) {
      this.retryDocument(row.documentId, row.key);
    }
  }

  private uploadRow(key: number): Promise<void> {
    const file = this.rows().find((r) => r.key === key)?.file;
    if (!file) return Promise.resolve();

    this.patchRow(key, {
      status: 'uploading',
      progress: 0,
      message: undefined,
      failure: undefined,
    });

    return new Promise<void>((resolve) => {
      this.uploadService.upload(file).subscribe({
        next: (event: HttpEvent<any>) => {
          if (event.type === HttpEventType.UploadProgress && event.total) {
            this.patchRow(key, { progress: Math.round((event.loaded / event.total) * 100) });
          } else if (event.type === HttpEventType.Response) {
            const documentId: number = event.body.uploadedDocumentId;
            this.patchRow(key, { documentId, status: 'processing', progress: 100 });

            // The OCR result may have arrived before this response.
            const early = this.earlyNotifications.get(documentId);
            if (early) {
              this.earlyNotifications.delete(documentId);
              this.applyNotification(key, early);
            }
            resolve();
          }
        },
        error: (err) => {
          this.patchRow(key, {
            status: 'error',
            failure: 'upload',
            message: this.uploadErrorMessage(err),
          });
          resolve();
        },
      });
    });
  }

  private applyNotification(key: number, result: OcrNotification) {
    if (result.status === 'PendingValidation') {
      this.patchRow(key, {
        status: 'PendingValidation',
        message: 'הנתונים זוהו. המסמך ממתין לסקירה ולאישור שלך.',
        failure: undefined,
      });
    } else if (result.status === 'Failed') {
      this.patchRow(key, {
        status: 'error',
        failure: 'ocr',
        message: result.processingError || 'לא ניתן היה לעבד את המסמך.',
      });
    }
  }

  private uploadErrorMessage(err: HttpErrorResponse): string {
    if (err.status === 0) return 'לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שנית.';
    if (err.status === 401) return 'פג תוקף ההתחברות. התחבר מחדש ונסה שנית.';
    if (err.status === 413) return 'הקובץ גדול מדי. הגודל המרבי הוא 10MB.';
    if (err.status === 400) {
      const body = typeof err.error === 'string' ? err.error : '';
      if (body.startsWith('File type not allowed')) return 'סוג הקובץ אינו נתמך.';
      if (body.startsWith('File size exceeds')) return 'הקובץ גדול מדי. הגודל המרבי הוא 10MB.';
      if (body.startsWith('File is empty')) return 'הקובץ ריק.';
      return 'הקובץ אינו תקין. בדוק אותו ונסה שנית.';
    }
    return 'שגיאה בהעלאת הקובץ. אנא נסה שנית.';
  }

  // ---- Awaiting review / failed panel ----------------------------------------------------------

  loadPending() {
    this.documentService.list([...PANEL_STATUSES]).subscribe({
      next: (docs) => {
        this.pendingDocs.set(docs);
        this.pendingError.set(null);
        this.pendingLoading.set(false);
      },
      error: (err) => {
        this.pendingError.set(parseHttpError(err, 'טעינת המסמכים הממתינים נכשלה.').message);
        this.pendingLoading.set(false);
      },
    });
  }

  /** Re-runs extraction for a failed document; the result arrives over SignalR. */
  retryDocument(documentId: number, rowKey?: number) {
    if (this.isBusy(documentId)) return;
    this.setBusy(documentId, true);
    this.actionError.set(null);

    this.documentService.retry(documentId).subscribe({
      next: () => {
        this.setBusy(documentId, false);
        if (rowKey != null) {
          this.patchRow(rowKey, { status: 'processing', message: undefined, failure: undefined });
        } else {
          this.pendingDocs.update((docs) => docs.filter((d) => d.id !== documentId));
          // Track it in the status list so the user sees it finish.
          this.rows.update((rows) => [
            ...rows,
            {
              ...this.newRow(null),
              documentId,
              status: 'processing',
              progress: 100,
            },
          ]);
        }
      },
      error: (err) => {
        this.setBusy(documentId, false);
        this.actionError.set(
          parseHttpError(err, 'הניסיון החוזר נכשל. נסה שוב מאוחר יותר.').message,
        );
        this.loadPending();
      },
    });
  }

  requestReject(documentId: number) {
    this.pendingReject.set(documentId);
  }

  cancelReject() {
    const id = this.pendingReject();
    if (id != null && this.isBusy(id)) return;
    this.pendingReject.set(null);
  }

  confirmReject() {
    const documentId = this.pendingReject();
    if (documentId == null || this.isBusy(documentId)) return;
    this.setBusy(documentId, true);
    this.actionError.set(null);

    this.documentService.reject(documentId).subscribe({
      next: () => {
        this.setBusy(documentId, false);
        this.pendingReject.set(null);
        this.pendingDocs.update((docs) => docs.filter((d) => d.id !== documentId));
        this.rows.update((rows) => rows.filter((r) => r.documentId !== documentId));
      },
      error: (err) => {
        this.setBusy(documentId, false);
        this.pendingReject.set(null);
        this.actionError.set(parseHttpError(err, 'דחיית המסמך נכשלה. נסה שוב.').message);
        this.loadPending();
      },
    });
  }

  openReview(documentId: number | undefined) {
    if (documentId) this.router.navigate(['/review', documentId]);
  }

  isBusy(documentId: number | undefined): boolean {
    return documentId != null && this.busyIds().has(documentId);
  }

  // ---- Presentation helpers --------------------------------------------------------------------

  rowName(row: UploadRow): string {
    return row.file?.name || `מסמך #${row.documentId}`;
  }

  rowProgress(row: UploadRow): number {
    return row.status === 'error' ? 100 : row.progress;
  }

  rowMessage(row: UploadRow): string {
    switch (row.status) {
      case 'PendingValidation':
        return row.message || 'הנתונים זוהו. ממתין לסקירה.';
      case 'processing':
        return 'מזהה את נתוני החשבונית…';
      case 'uploading':
        return 'מעלה לשרת…';
      case 'error':
        return row.message || 'שגיאה';
      default:
        return 'ממתין';
    }
  }

  getStatusLabel(status: RowStatus): string {
    const map: Record<RowStatus, string> = {
      pending: 'ממתין',
      uploading: 'מעלה...',
      processing: 'מעבד',
      PendingValidation: 'ממתין לאישור',
      error: 'נכשל',
    };
    return map[status] ?? status;
  }

  getStatusClasses(status: RowStatus): string {
    /* Returns wf-tag tone modifier classes (used alongside `.wf-tag`). */
    const map: Record<RowStatus, string> = {
      pending: '',
      uploading: 'wf-tag-accent',
      processing: 'wf-tag-accent',
      PendingValidation: 'wf-tag-warn',
      error: 'wf-tag-danger',
    };
    return map[status] ?? '';
  }

  docIcon(fileType: string): string {
    if (fileType === 'pdf') return 'pi-file-pdf';
    if (fileType) return 'pi-image';
    return 'pi-file';
  }

  // ---- State helpers ---------------------------------------------------------------------------

  private newRow(file: File | null): UploadRow {
    return {
      key: this.nextKey++,
      file,
      fileIcon: file ? this.getFileIcon(file) : 'pi-file',
      fileIconColor: file ? this.getFileIconColor(file) : 'fu-icon-file',
      progress: 0,
      status: 'pending',
    };
  }

  private patchRow(key: number, patch: Partial<UploadRow>) {
    this.rows.update((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  private setBusy(documentId: number, busy: boolean) {
    this.busyIds.update((ids) => {
      const next = new Set(ids);
      if (busy) next.add(documentId);
      else next.delete(documentId);
      return next;
    });
  }

  /* Returns a PrimeIcons class for the file kind. */
  private getFileIcon(file: File): string {
    if (file.type === 'application/pdf') return 'pi-file-pdf';
    if (file.type.startsWith('image/')) return 'pi-image';
    return 'pi-file';
  }

  private getFileIconColor(file: File): string {
    if (file.type === 'application/pdf') return 'fu-icon-pdf';
    if (file.type.startsWith('image/')) return 'fu-icon-image';
    return 'fu-icon-file';
  }
}
