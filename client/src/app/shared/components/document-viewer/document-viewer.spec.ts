import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { COPY } from '../../../core/copy/he';
import { Device } from '../../../layout/shell/device';
import { DocumentService } from '../../data-access/documents/document.service';
import { DocumentViewer } from './document-viewer';

const copy = COPY.documentViewer;

// A 1×1 PNG, so the image really loads.
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

describe('DocumentViewer', () => {
  let fixture: ComponentFixture<DocumentViewer>;
  let host: HTMLElement;
  const phone = signal(false);

  async function render(type: 'image/png' | 'application/pdf' | 'image/tiff', isPhone: boolean) {
    phone.set(isPhone);
    const blob = type === 'image/png' ? new Blob([PNG], { type }) : new Blob(['x'], { type });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Device, useValue: { phone } },
        { provide: DocumentService, useValue: { getFile: () => of(blob) } },
      ],
    });
    fixture = TestBed.createComponent(DocumentViewer);
    fixture.componentRef.setInput('documentId', 12);
    fixture.componentRef.setInput('label', 'החשבונית המקורית');
    await fixture.whenStable();
    host = fixture.nativeElement;
  }

  const byLabel = (label: string) => host.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  const scroller = () => host.querySelector<HTMLElement>('.dv-image-scroll')!;

  function touch(type: string, id: number, x: number, y: number, at = 0) {
    const event = new PointerEvent(type, {
      pointerId: id,
      pointerType: 'touch',
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    });
    if (at) Object.defineProperty(event, 'timeStamp', { value: at });
    scroller().dispatchEvent(event);
  }

  describe('an image, from 768px', () => {
    beforeEach(() => render('image/png', false));

    it('keeps the zoom, rotate and download buttons', () => {
      expect(byLabel(copy.zoomOut)).not.toBeNull();
      expect(byLabel(copy.zoomIn)).not.toBeNull();
      expect(byLabel(copy.rotate)).not.toBeNull();
      expect(byLabel(COPY.common.downloadFile)?.getAttribute('download')).toBe('document-12.png');
      expect(byLabel(copy.more)).toBeNull();
    });

    it('lets the region scroll with one finger and pinch with two', () => {
      expect(getComputedStyle(scroller()).touchAction).toBe('pan-x pan-y');
    });
  });

  describe('an image, on a phone', () => {
    beforeEach(() => render('image/png', true));

    it('has only the label and "⋯", with rotate and download in it', async () => {
      expect(byLabel(copy.zoomIn)).toBeNull();
      expect(byLabel(copy.rotate)).toBeNull();
      const more = byLabel(copy.more) as HTMLButtonElement;
      expect(more.getAttribute('aria-expanded')).toBe('false');

      more.click();
      await fixture.whenStable();
      expect(more.getAttribute('aria-expanded')).toBe('true');
      const items = [...host.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      expect(items.map((i) => i.textContent?.trim())).toEqual([copy.rotateShort, copy.download]);
      expect(items[1].getAttribute('download')).toBe('document-12.png');

      items[0].click();
      await fixture.whenStable();
      expect(fixture.componentInstance.rotation()).toBe(90);
      expect(more.getAttribute('aria-expanded')).toBe('false');
    });

    it('pinches between 25% and 300%', async () => {
      const viewer = fixture.componentInstance;
      touch('pointerdown', 1, 100, 200);
      touch('pointerdown', 2, 200, 200);
      touch('pointermove', 2, 300, 200); // 100 → 200 apart
      expect(viewer.zoom()).toBe(200);
      touch('pointermove', 2, 2000, 200);
      expect(viewer.zoom()).toBe(300);
      touch('pointermove', 2, 110, 200);
      expect(viewer.zoom()).toBe(25);
      touch('pointerup', 2, 110, 200);
      touch('pointerup', 1, 100, 200);

      // A new pinch starts from the zoom it found.
      touch('pointerdown', 3, 100, 200);
      touch('pointerdown', 4, 200, 200);
      touch('pointermove', 4, 400, 200);
      expect(viewer.zoom()).toBe(75);
      await fixture.whenStable();
    });

    it('ignores a mouse and a single finger', () => {
      const viewer = fixture.componentInstance;
      scroller().dispatchEvent(
        new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'mouse', clientX: 0 }),
      );
      touch('pointerdown', 1, 100, 200);
      touch('pointermove', 1, 300, 400);
      expect(viewer.zoom()).toBe(100);
    });

    it('a double tap toggles 100% and 200%', () => {
      const viewer = fixture.componentInstance;
      touch('pointerdown', 1, 100, 100, 1000);
      touch('pointerup', 1, 100, 100, 1050);
      touch('pointerdown', 2, 104, 102, 1200);
      touch('pointerup', 2, 104, 102, 1250);
      expect(viewer.zoom()).toBe(200);

      touch('pointerdown', 3, 104, 102, 2000);
      touch('pointerup', 3, 104, 102, 2050);
      touch('pointerdown', 4, 104, 102, 2200);
      touch('pointerup', 4, 104, 102, 2250);
      expect(viewer.zoom()).toBe(100);
    });

    it('the last finger of a pinch is not a tap', () => {
      const viewer = fixture.componentInstance;
      touch('pointerdown', 1, 100, 200, 1000);
      touch('pointerdown', 2, 200, 200, 1010);
      touch('pointermove', 2, 300, 200, 1100);
      touch('pointerup', 1, 100, 200, 1150);
      touch('pointerup', 2, 300, 200, 1160);
      expect(viewer.zoom()).toBe(200);
      // A tap right after: one tap, not a double tap with the pinch's last finger.
      touch('pointerdown', 3, 300, 200, 1250);
      touch('pointerup', 3, 300, 200, 1300);
      expect(viewer.zoom()).toBe(200);
    });

    it('a pan the browser takes over (pointercancel) is not a tap', () => {
      const viewer = fixture.componentInstance;
      touch('pointerdown', 1, 100, 100, 1000);
      touch('pointercancel', 1, 100, 100, 1050);
      touch('pointerdown', 2, 100, 100, 1100);
      touch('pointerup', 2, 100, 100, 1150);
      expect(viewer.zoom()).toBe(100);
    });
  });

  describe('a PDF', () => {
    it('from 768px: the browser’s viewer and "פתח בלשונית חדשה"', async () => {
      await render('application/pdf', false);
      expect(host.querySelector('iframe.dv-pdf')).not.toBeNull();
      const open = byLabel(copy.openInNewTab);
      expect(open?.getAttribute('target')).toBe('_blank');
      expect(open?.getAttribute('rel')).toBe('noopener');
      expect(byLabel(COPY.common.downloadFile)?.getAttribute('download')).toBe('document-12.pdf');
      expect(byLabel(copy.rotate)).toBeNull();
    });

    it('on a phone: a card with "פתח את הקובץ" and "הורד", no iframe and no "⋯"', async () => {
      await render('application/pdf', true);
      expect(host.querySelector('iframe')).toBeNull();
      expect(byLabel(copy.more)).toBeNull();
      expect(host.textContent).toContain(copy.pdfOnPhone);
      const links = [...host.querySelectorAll<HTMLAnchorElement>('.dv-card-actions a')];
      expect(links.map((a) => a.textContent?.trim())).toEqual([copy.openFile, copy.download]);
      expect(links[0].target).toBe('_blank');
      expect(links[1].getAttribute('download')).toBe('document-12.pdf');
    });
  });

  it('a TIFF keeps its "no preview" card with a download, on a phone too', async () => {
    await render('image/tiff', true);
    expect(host.textContent).toContain(copy.noPreview);
    expect(host.querySelector('a[download="document-12.tiff"]')).not.toBeNull();
    expect(byLabel(copy.more)).toBeNull();
  });
});
