import { Component, ViewChild, ChangeDetectorRef, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse, HttpEvent, HttpEventType } from '@angular/common/http';
import { FileUpload } from '../../../shared/components/file-upload/file-upload';
import { UploadService } from '../data-access/upload.service';
import {
  OcrNotification,
  OcrNotificationService,
} from '../data-access/ocr-notification.service';
import { Subscription } from 'rxjs';
import { Router } from '@angular/router';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';

interface UploadStatus {
  fileName: string;
  fileIcon: string;
  fileIconColor: string;
  documentId?: number;
  invoiceId?: number;
  progress: number;
  status: 'pending' | 'uploading' | 'processing' | 'PendingValidation' | 'completed' | 'error';
  message?: string;
  canReview?: boolean;
}

@Component({
  selector: 'app-upload',
  standalone: true,
  imports: [CommonModule, FileUpload, TopBarComponent],
  templateUrl: './upload.html',
  styleUrl: './upload.css',
})
export class Upload implements OnInit, OnDestroy {
  @ViewChild(FileUpload) fileUploadComponent!: FileUpload;

  files: File[] = [];
  uploadStatuses: UploadStatus[] = [];
  isUploading = false;
  validationErrors: string[] = [];

  private signalRSubscription?: Subscription;
  // Notifications that arrived before their upload's HTTP response, keyed by documentId.
  private earlyNotifications = new Map<number, OcrNotification>();

  constructor(
    private uploadService: UploadService,
    private ocrNotification: OcrNotificationService,
    private cdr: ChangeDetectorRef,
    private router: Router,
  ) {}

  ngOnInit() {
    this.signalRSubscription = this.ocrNotification.ocrResult$.subscribe((result) => {
      const status = this.uploadStatuses.find((s) => s.documentId === result.documentId);
      if (status) {
        this.applyNotification(status, result);
      } else {
        this.earlyNotifications.set(result.documentId, result);
      }
    });
    // Errors are logged by the service; uploads still work without live updates.
    this.ocrNotification.startConnection().catch(() => undefined);
  }

  ngOnDestroy() {
    this.signalRSubscription?.unsubscribe();
    this.earlyNotifications.clear();
    this.ocrNotification.stopConnection();
  }

  private applyNotification(status: UploadStatus, result: OcrNotification) {
    if (result.status === 'PendingValidation') {
      status.status = 'PendingValidation';
      status.message = 'ה-OCR הושלם. המסמך ממתין לאישורך.';
      status.canReview = true;
    } else if (result.status === 'Failed') {
      status.status = 'error';
      status.message = `שגיאת OCR: ${result.processingError ?? 'עיבוד נכשל'}`;
      status.canReview = false;
    }
    this.cdr.detectChanges();
  }

  onFilesSelected(files: File[]) {
    if (files.length === 0) {
      this.files = [];
      return;
    }
    this.files = files;
    this.uploadStatuses = files.map((file) => ({
      fileName: file.name,
      fileIcon: this.getFileIcon(file),
      fileIconColor: this.getFileIconColor(file),
      progress: 0,
      status: 'pending',
    }));
  }

  onValidationError(msg: string) {
    this.validationErrors = [...this.validationErrors, msg];
    // Auto-dismiss after 5 seconds
    setTimeout(() => {
      this.validationErrors = this.validationErrors.filter((e) => e !== msg);
      this.cdr.detectChanges();
    }, 5000);
  }

  dismissError(index: number) {
    this.validationErrors.splice(index, 1);
    this.validationErrors = [...this.validationErrors];
  }

  async onUpload() {
    if (this.files.length === 0) return;

    this.isUploading = true;

    // Join the notifications group before uploading, so no OcrFinished is missed.
    // If the hub is unavailable, upload anyway.
    await this.ocrNotification.startConnection().catch(() => undefined);

    for (let i = 0; i < this.files.length; i++) {
      await this.processFile(this.files[i], i);
    }

    this.isUploading = false;
    this.files = [];

    if (this.fileUploadComponent) {
      this.fileUploadComponent.clearFiles();
    }
  }

  private async processFile(file: File, index: number): Promise<void> {
    const status = this.uploadStatuses[index];
    status.status = 'uploading';
    status.progress = 0;
    this.cdr.detectChanges();

    return new Promise<void>((resolve) => {
      this.uploadService.upload(file).subscribe({
        next: (event: HttpEvent<any>) => {
          if (event.type === HttpEventType.UploadProgress && event.total) {
            status.progress = Math.round((event.loaded / event.total) * 100);
            this.cdr.detectChanges();
          } else if (event.type === HttpEventType.Response) {
            const documentId: number = event.body.uploadedDocumentId;
            status.documentId = documentId;
            status.status = 'processing';
            status.progress = 100;
            status.message = 'מעבד נתונים ברקע...';

            // The OCR result may have arrived before this response.
            const early = this.earlyNotifications.get(documentId);
            if (early) {
              this.earlyNotifications.delete(documentId);
              this.applyNotification(status, early);
            }
            this.cdr.detectChanges();
            resolve();
          }
        },
        error: (err) => {
          status.status = 'error';
          status.message = this.uploadErrorMessage(err);
          this.cdr.detectChanges();
          resolve();
        },
      });
    });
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

  openReview(documentId: number | undefined) {
    if (documentId) {
      this.router.navigate(['/review', documentId]);
    }
  }

  getStatusLabel(status: UploadStatus['status']): string {
    const map: Record<string, string> = {
      pending: 'ממתין',
      uploading: 'מעלה...',
      processing: 'מעבד OCR',
      PendingValidation: 'ממתין לאישור',
      completed: 'הושלם',
      error: 'שגיאה',
    };
    return map[status] ?? status;
  }

  getStatusClasses(status: UploadStatus['status']): string {
    /* Returns wf-tag tone modifier classes (used alongside `.wf-tag`). */
    const map: Record<string, string> = {
      pending: '',
      uploading: 'wf-tag-accent',
      processing: 'wf-tag-accent',
      PendingValidation: 'wf-tag-warn',
      completed: 'wf-tag-success',
      error: 'wf-tag-danger',
    };
    return map[status] ?? '';
  }

  /* Returns a PrimeIcons class for the file kind. Previously used Font Awesome
     classes; FA isn't actually loaded globally, so we use PrimeIcons here. */
  private getFileIcon(file: File): string {
    if (file.type === 'application/pdf') return 'pi-file-pdf';
    if (file.type.startsWith('image/')) return 'pi-image';
    return 'pi-file';
  }

  private getFileIconColor(file: File): string {
    /* Kept on the interface so the upload-status row can colour-code icons,
       but resolved via tokens rather than Tailwind utility classes. */
    if (file.type === 'application/pdf') return 'fu-icon-pdf';
    if (file.type.startsWith('image/')) return 'fu-icon-image';
    return 'fu-icon-file';
  }
}
