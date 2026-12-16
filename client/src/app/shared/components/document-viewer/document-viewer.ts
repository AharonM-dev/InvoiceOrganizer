import {
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { DomSanitizer, SafeResourceUrl, SafeUrl } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { DocumentService } from '../../data-access/documents/document.service';
import { DocumentSource } from '../../data-access/documents/document.model';
import { COPY } from '../../../core/copy/he';
import { Menu, MenuItem } from '../../ui/menu/menu';
import { PageState } from '../../ui/page-state/page-state';
import { Device } from '../../../layout/shell/device';
import {
  Point,
  Tap,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  anchorScroll,
  clampZoom,
  distance,
  doubleTapZoom,
  isDoubleTap,
  midpoint,
  pinchZoom,
} from './zoom-gestures';

type ViewerState = 'idle' | 'loading' | 'ready' | 'not-found' | 'error';
type FileKind = 'image' | 'pdf' | 'unsupported';

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/tiff': '.tiff',
};

/**
 * Shows the original file of an uploaded document (`documentId`) or of a saved invoice (`invoiceId`).
 * The file is fetched as a blob with the JWT and shown from an object URL, which is revoked when the
 * source changes and on destroy. Formats browsers can't display (TIFF) get a download button instead.
 *
 * - Images: zoom 25–300% (buttons, a two-finger pinch, a double tap) and rotate.
 * - PDFs, from 768px: the browser's own viewer in an iframe, with "פתח בלשונית חדשה". On a phone, a
 *   card with "פתח את הקובץ" and "הורד": iOS Safari shows only a PDF's first page in an iframe and
 *   Android Chrome shows nothing (R5.4, the user's decision: no PDF package).
 * - On a phone the toolbar is the label and a "⋯" menu with rotate and download; zoom is by pinch.
 */
@Component({
  selector: 'app-document-viewer',
  standalone: true,
  imports: [Menu, MenuItem, PageState],
  templateUrl: './document-viewer.html',
  styleUrl: './document-viewer.css',
})
export class DocumentViewer implements OnDestroy {
  private documentService = inject(DocumentService);
  private sanitizer = inject(DomSanitizer);
  private injector = inject(Injector);
  protected readonly phone = inject(Device).phone;

  documentId = input<number | null | undefined>(null);
  invoiceId = input<number | null | undefined>(null);
  /** Header text, e.g. "מסמך #12". */
  label = input('');

  protected readonly copy = COPY.documentViewer;
  protected readonly common = COPY.common;
  protected readonly zoomMin = ZOOM_MIN;
  protected readonly zoomMax = ZOOM_MAX;

  readonly state = signal<ViewerState>('idle');
  readonly kind = signal<FileKind>('unsupported');
  readonly zoom = signal(100);
  readonly rotation = signal(0);
  /** Natural width / height of the loaded image; A4 portrait until it loads. */
  readonly imageAspect = signal(1 / Math.SQRT2);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly imageBox = viewChild<ElementRef<HTMLElement>>('imageBox');

  /** The touch pointers on the image, by id. */
  private readonly touches = new Map<number, Point>();
  /** While two fingers are down: their distance and the zoom when the second one touched. */
  private pinch: { startDistance: number; startZoom: number } | null = null;
  /** The last single tap, for a double tap. */
  private lastTap: Tap | null = null;
  /** The fingers down now were part of a pinch: none of them ends as a tap. */
  private pinched = false;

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
    this.zoom.update((z) => clampZoom(z + ZOOM_STEP));
  }

  zoomOut(): void {
    this.zoom.update((z) => clampZoom(z - ZOOM_STEP));
  }

  resetZoom(): void {
    this.zoom.set(100);
  }

  rotate(): void {
    this.rotation.update((r) => (r + 90) % 360);
  }

  // ---- Touch: pinch and double tap -----------------------------------------------------------
  // The scroll region has `touch-action: pan-x pan-y`: one finger scrolls (the browser's own pan),
  // and the page itself never zooms. Two fingers set `zoom`; a pan the browser takes over ends the
  // pointer with pointercancel.

  onPointerDown(event: PointerEvent): void {
    if (event.pointerType !== 'touch') return;
    this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      this.pinch = { startDistance: distance(a, b), startZoom: this.zoom() };
      this.pinched = true;
      this.lastTap = null;
    }
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.touches.has(event.pointerId)) return;
    this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!this.pinch || this.touches.size !== 2) return;
    const [a, b] = [...this.touches.values()];
    this.zoomAround(
      pinchZoom(this.pinch.startZoom, this.pinch.startDistance, distance(a, b)),
      midpoint(a, b),
    );
  }

  /**
   * pointerup and pointercancel. A lone finger lifted without a pan is a tap; the fingers of a
   * pinch, the last one included, are not.
   */
  onPointerEnd(event: PointerEvent): void {
    if (!this.touches.delete(event.pointerId)) return;
    if (this.touches.size < 2) this.pinch = null;
    const pinched = this.pinched;
    if (this.touches.size === 0) this.pinched = false;
    if (pinched || event.type !== 'pointerup' || this.touches.size > 0) return;

    const tap: Tap = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    if (isDoubleTap(this.lastTap, tap)) {
      this.lastTap = null;
      this.zoomAround(doubleTapZoom(this.zoom()), tap);
    } else {
      this.lastTap = tap;
    }
  }

  /** Sets the zoom and keeps the point under the fingers where it was. */
  private zoomAround(zoom: number, anchor: Point): void {
    if (zoom === this.zoom()) return;
    const box = this.imageBox()?.nativeElement;
    const before = box?.getBoundingClientRect();
    this.zoom.set(zoom);
    if (!box || !before) return;
    afterNextRender(
      {
        write: () => {
          const scroller = this.scroller()?.nativeElement;
          if (!scroller) return;
          const shift = anchorScroll(before, box.getBoundingClientRect(), anchor);
          scroller.scrollLeft += shift.x;
          scroller.scrollTop += shift.y;
        },
      },
      { injector: this.injector },
    );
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
    this.touches.clear();
    this.pinch = null;
    this.lastTap = null;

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
