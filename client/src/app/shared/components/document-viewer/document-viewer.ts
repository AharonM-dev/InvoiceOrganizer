import {
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { DomSanitizer, SafeResourceUrl, SafeUrl } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { DocumentService } from '../../data-access/documents/document.service';
import { DocumentSource } from '../../data-access/documents/document.model';
import { COPY } from '../../../core/copy/he';
import { PageState } from '../../ui/page-state/page-state';

type ViewerState = 'idle' | 'loading' | 'ready' | 'not-found' | 'error';
type FileKind = 'image' | 'pdf' | 'unsupported';

const ZOOM_MIN = 25;
const ZOOM_MAX = 300;
const ZOOM_STEP = 25;

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/tiff': '.tiff',
};

/**
 * Shows the original file of an uploaded document (`documentId`) or of a saved invoice (`invoiceId`).
 * The file is fetched as a blob with the JWT and shown from an object URL, which is revoked when the
 * source changes and on destroy. Images get zoom and rotate, PDFs use the browser's built-in viewer,
 * and formats browsers can't display (TIFF) get a download button instead.
 */
@Component({
  selector: 'app-document-viewer',
  standalone: true,
  imports: [PageState],
  templateUrl: './document-viewer.html',
  styleUrl: './document-viewer.css',
})
export class DocumentViewer implements OnDestroy {
  private documentService = inject(DocumentService);
  private sanitizer = inject(DomSanitizer);

  documentId = input<number | null | undefined>(null);
  invoiceId = input<number | null | undefined>(null);
  /** Header text, e.g. "מסמך #12". */
  label = input('');

  protected readonly copy = COPY.documentViewer;
  protected readonly common = COPY.common;

  readonly state = signal<ViewerState>('idle');
  readonly kind = signal<FileKind>('unsupported');
  readonly zoom = signal(100);
  readonly rotation = signal(0);
  /** Natural width / height of the loaded image; A4 portrait until it loads. */
  readonly imageAspect = signal(1 / Math.SQRT2);

  private objectUrl = signal<string | null>(null);
  private contentType = signal('');
  private subscription?: Subscription;

  private source = computed<DocumentSource | null>(() => {
    const documentId = this.documentId();
    const invoiceId = this.invoiceId();
    if (documentId) return { documentId };
    if (invoiceId) return { invoiceId };
    return null;
  });

  /** Blob URLs are created by this component from the API response, so they are trusted. */
  readonly resourceUrl = computed<SafeResourceUrl | null>(() => {
    const url = this.objectUrl();
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null;
  });
  readonly downloadUrl = computed<SafeUrl | null>(() => {
    const url = this.objectUrl();
    return url ? this.sanitizer.bypassSecurityTrustUrl(url) : null;
  });

  readonly downloadName = computed(() => {
    const source = this.source();
    const base = !source
      ? 'document'
      : 'documentId' in source
        ? `document-${source.documentId}`
        : `invoice-${source.invoiceId}`;
    return base + (EXTENSIONS[this.contentType()] ?? '');
  });

  readonly imageTransform = computed(() => `rotate(${this.rotation()}deg)`);
  readonly isSideways = computed(() => this.rotation() % 180 !== 0);

  constructor() {
    effect(() => {
      const source = this.source();
      untracked(() => this.load(source));
    });
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
    this.releaseUrl();
  }

  reload(): void {
    this.load(this.source());
  }

  zoomIn(): void {
    this.zoom.update((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP));
  }

  zoomOut(): void {
    this.zoom.update((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP));
  }

  resetZoom(): void {
    this.zoom.set(100);
  }

  rotate(): void {
    this.rotation.update((r) => (r + 90) % 360);
  }

  onImageLoad(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (img.naturalWidth && img.naturalHeight) {
      this.imageAspect.set(img.naturalWidth / img.naturalHeight);
    }
  }

  /** Some image files can't be decoded by the browser after all; offer the download instead. */
  onImageError(): void {
    this.kind.set('unsupported');
  }

  private load(source: DocumentSource | null): void {
    this.subscription?.unsubscribe();
    this.releaseUrl();
    this.zoom.set(100);
    this.rotation.set(0);
    this.imageAspect.set(1 / Math.SQRT2);

    if (!source) {
      this.state.set('idle');
      return;
    }

    this.state.set('loading');
    this.subscription = this.documentService.getFile(source).subscribe({
      next: (blob) => {
        this.contentType.set(blob.type);
        this.kind.set(fileKind(blob.type));
        this.objectUrl.set(URL.createObjectURL(blob));
        this.state.set('ready');
      },
      error: (err: unknown) => {
        const status = err instanceof HttpErrorResponse ? err.status : 0;
        this.state.set(status === 404 ? 'not-found' : 'error');
      },
    });
  }

  private releaseUrl(): void {
    const url = this.objectUrl();
    if (url) URL.revokeObjectURL(url);
    this.objectUrl.set(null);
    this.contentType.set('');
  }
}

function fileKind(contentType: string): FileKind {
  if (contentType === 'application/pdf') return 'pdf';
  // TIFF is an image type, but most browsers can't render it.
  if (contentType === 'image/png' || contentType === 'image/jpeg') return 'image';
  return 'unsupported';
}
