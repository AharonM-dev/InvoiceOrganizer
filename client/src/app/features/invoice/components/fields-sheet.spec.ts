import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { COPY } from '../../../core/copy/he';
import {
  FieldsSheet,
  SHEET_GAP,
  SHEET_MIN_VISIBLE,
  dragTop,
  halfTop,
  snapFull,
} from './fields-sheet';

const copy = COPY.invoice.sheet;

@Component({
  imports: [FieldsSheet],
  template: `
    <div class="box" style="position: relative; height: 600px">
      <div #anchor style="height: 200px">original</div>
      <app-fields-sheet [anchor]="anchor" label="פרטי החשבונית" [startFull]="startFull()">
        <input id="field" />
        <button id="plain" type="button">plain</button>
        <div sheetBar class="bar">bar</div>
      </app-fields-sheet>
    </div>
  `,
})
class Host {
  readonly startFull = signal(false);
}

describe('FieldsSheet', () => {
  describe('math', () => {
    it('starts half open just below the original, keeping the sheet on screen', () => {
      expect(halfTop(200, 600)).toBe(200 + SHEET_GAP);
      expect(halfTop(550, 600)).toBe(600 - SHEET_MIN_VISIBLE);
      expect(halfTop(500, 100)).toBe(0);
    });

    it('drags between full (0) and half', () => {
      expect(dragTop(212, -50, 212)).toBe(162);
      expect(dragTop(212, -400, 212)).toBe(0);
      expect(dragTop(0, 400, 212)).toBe(212);
    });

    it('snaps to the nearer state', () => {
      expect(snapFull(100, 212)).toBeTrue();
      expect(snapFull(110, 212)).toBeFalse();
    });
  });

  describe('in a page', () => {
    let fixture: ComponentFixture<Host>;
    let host: HTMLElement;
    const sheet = () => host.querySelector<HTMLElement>('.fs')!;
    const handle = () => host.querySelector<HTMLButtonElement>('.fs-handle')!;

    async function render(startFull = false) {
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
      fixture = TestBed.createComponent(Host);
      fixture.componentInstance.startFull.set(startFull);
      document.body.appendChild(fixture.nativeElement);
      await fixture.whenStable();
      // The ResizeObserver's first call.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      host = fixture.nativeElement;
    }

    afterEach(() => fixture.nativeElement.remove());

    it('is a named region, half open below the original, with the bar under its content', async () => {
      await render();
      expect(sheet().getAttribute('aria-label')).toBe('פרטי החשבונית');
      expect(sheet().style.getPropertyValue('--fs-half')).toBe(`${200 + SHEET_GAP}px`);
      expect(sheet().offsetTop).toBe(200 + SHEET_GAP);
      expect(sheet().lastElementChild!.classList).toContain('bar');
      expect(handle().getAttribute('aria-controls')).toBe(host.querySelector('.fs-body')!.id);
    });

    it('the handle is a button that switches half and full', async () => {
      await render();
      expect(handle().getAttribute('aria-expanded')).toBe('false');
      expect(handle().getAttribute('aria-label')).toBe(copy.expand);
      handle().click();
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('true');
      expect(handle().getAttribute('aria-label')).toBe(copy.collapse);
      expect(sheet().classList).toContain('is-full');
      handle().click();
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('false');
    });

    it('makes the original inert while full, not while half open', async () => {
      await render();
      const anchor = host.querySelector<HTMLElement>('.box > div')!;
      expect(anchor.inert).toBeFalse();
      handle().click();
      await fixture.whenStable();
      expect(anchor.inert).toBeTrue();
      handle().click();
      await fixture.whenStable();
      expect(anchor.inert).toBeFalse();
    });

    it('a drag cut short (pointercancel) leaves the next tap a toggle', async () => {
      await render();
      const pointer = (type: string, y: number) =>
        handle().dispatchEvent(
          new PointerEvent(type, { pointerId: 1, button: 0, clientY: y, bubbles: true }),
        );
      pointer('pointerdown', 500);
      pointer('pointermove', 480);
      pointer('pointercancel', 480);
      await fixture.whenStable();
      handle().click();
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('true');
    });

    it('opens full when a field takes focus, not for a button', async () => {
      await render();
      host
        .querySelector<HTMLButtonElement>('#plain')!
        .dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('false');
      host
        .querySelector<HTMLInputElement>('#field')!
        .dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      // At once, before any render: a select's list opening on the next click aligns to the field.
      expect(sheet().offsetTop).toBe(0);
      expect(sheet().getAnimations().length).toBe(0);
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('true');
      expect(sheet().classList).toContain('is-full');
    });

    it('moves to a new measure at once, without a transition', async () => {
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
      fixture = TestBed.createComponent(Host);
      host = fixture.nativeElement;
      document.body.appendChild(host);
      // The page's body not laid out yet: no height, so the first measure says 0.
      host.querySelector<HTMLElement>('.box')!.style.height = '0px';
      await fixture.whenStable();
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      expect(sheet().offsetTop).toBe(0);

      host.querySelector<HTMLElement>('.box')!.style.height = '600px';
      // The ResizeObserver's call, after the frame's layout.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      expect(sheet().getAnimations().length).toBe(0);
      expect(sheet().offsetTop).toBe(200 + SHEET_GAP);
      expect(sheet().style.transitionProperty).toBe('');
    });

    it('focus from a pointer opens full on its click, before the field handles it', async () => {
      await render();
      const field = host.querySelector<HTMLInputElement>('#field')!;
      let topAtClick = -1;
      field.addEventListener('click', () => (topAtClick = sheet().offsetTop));
      field.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      field.focus();
      // Still half open: the field stays under the pointer until its click.
      expect(sheet().offsetTop).toBe(200 + SHEET_GAP);
      field.click();
      expect(topAtClick).toBe(0);
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('true');
    });

    it('can start full (a short screen)', async () => {
      await render(true);
      expect(handle().getAttribute('aria-expanded')).toBe('true');
    });

    it('opens full when startFull turns true later (a phone turned on its side)', async () => {
      await render();
      expect(handle().getAttribute('aria-expanded')).toBe('false');
      fixture.componentInstance.startFull.set(true);
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('true');
      expect(sheet().classList).toContain('is-full');
      // Turned back upright: half open again.
      fixture.componentInstance.startFull.set(false);
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('false');
    });

    it('snaps a drag to the nearer state, and the click after it is not a toggle', async () => {
      await render();
      const pointer = (type: string, y: number) =>
        handle().dispatchEvent(
          new PointerEvent(type, { pointerId: 1, button: 0, clientY: y, bubbles: true }),
        );
      pointer('pointerdown', 500);
      pointer('pointermove', 450);
      expect(sheet().classList).toContain('is-dragging');
      expect(sheet().style.insetBlockStart).toBe(`${200 + SHEET_GAP - 50}px`);
      pointer('pointerup', 450);
      handle().click();
      await fixture.whenStable();
      // 162 is nearer half (212) than full (0): back to half.
      expect(handle().getAttribute('aria-expanded')).toBe('false');
      expect(sheet().style.insetBlockStart).toBe('');
      expect(sheet().classList).not.toContain('is-dragging');

      pointer('pointerdown', 500);
      pointer('pointermove', 300);
      pointer('pointerup', 300);
      handle().click();
      await fixture.whenStable();
      expect(handle().getAttribute('aria-expanded')).toBe('true');
    });
  });
});
