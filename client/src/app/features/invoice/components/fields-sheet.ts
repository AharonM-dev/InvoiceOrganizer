import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  effect,
  inject,
  input,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { COPY } from '../../../core/copy/he';

let nextId = 0;

/** Space between the bottom of the original and the top of a half-open sheet. */
export const SHEET_GAP = 12;

/**
 * A half-open sheet keeps at least this much on screen: its handle, the action bar and a line of
 * content, also when the original is tall for the screen (a phone on its side, original shown).
 */
export const SHEET_MIN_VISIBLE = 140;

/** A drag shorter than this is a tap on the handle. */
const DRAG_SLOP = 4;

/** Focus in one of these, in a half-open sheet, opens it to full (R5.3). */
const FIELD_SELECTOR = 'input, select, textarea, [role="combobox"]';

/** The half-open top: just below the original, but never so low that the sheet leaves the screen. */
export function halfTop(anchorBottom: number, containerHeight: number): number {
  return Math.max(0, Math.min(anchorBottom + SHEET_GAP, containerHeight - SHEET_MIN_VISIBLE));
}

/** The state a drag ends in: the nearer of full (top 0) and half (top `half`). */
export function snapFull(top: number, half: number): boolean {
  return top < half / 2;
}

/** The sheet's top during a drag, between full (0) and half. */
export function dragTop(startTop: number, dy: number, half: number): number {
  return Math.min(Math.max(startTop + dy, 0), Math.max(half, 0));
}

/**
 * The invoice's fields on a phone (spec §4.3, R5.3): a sheet docked at the bottom, under the
 * original. Not modal: the original above a half-open sheet stays visible and usable.
 *
 * - Half open (the default; `startFull` opens it full): its top is just below `anchor` (the
 *   original), measured with a ResizeObserver. Full: it covers the original, up to the top of its
 *   positioned container.
 * - The handle drags it between the two and snaps to the nearer; it is also a button with
 *   `aria-expanded`, so a keyboard or a screen reader can switch without dragging.
 * - Focus in a field of a half-open sheet opens it to full, at once (no move).
 * - Full, it covers the anchor, which is then inert: no focus or screen-reader reading under it.
 * - Its content scrolls inside it; `[sheetBar]` content stays under the content, at the bottom.
 * - Under reduced motion the global rule (base.css) turns the move into a jump.
 *
 * The host takes no box of its own (`display: contents`): the sheet is placed against the nearest
 * positioned ancestor, which must also be the anchor's offsetParent.
 */
@Component({
  selector: 'app-fields-sheet',
  template: `
    <section #sheet class="fs" [class.is-full]="expanded()" [attr.aria-label]="label() || null">
      <button
        type="button"
        class="fs-handle"
        [attr.aria-expanded]="expanded()"
        [attr.aria-controls]="bodyId"
        [attr.aria-label]="expanded() ? copy.collapse : copy.expand"
        (pointerdown)="onPointerDown($event)"
        (pointermove)="onPointerMove($event)"
        (pointerup)="onPointerUp($event)"
        (pointercancel)="onPointerUp($event)"
        (click)="onHandleClick()"
      >
        <span class="fs-grip" aria-hidden="true"></span>
      </button>
      <div
        #body
        class="fs-body"
        [id]="bodyId"
        (pointerdown)="pointerPending = true"
        (pointercancel)="pointerPending = false"
        (focusin)="onFocusIn($event)"
      >
        <ng-content />
      </div>
      <ng-content select="[sheetBar]" />
    </section>
  `,
  styleUrl: './fields-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FieldsSheet {
  /** The element the half-open sheet starts below (the original). */
  readonly anchor = input<HTMLElement | null | undefined>(null);
  /** Accessible name of the sheet. */
  readonly label = input('');
  /**
   * Opens full: a short screen, where half open would leave little room (R5.3). Also when it turns
   * true later (a phone turned on its side keeps the same sheet).
   */
  readonly startFull = input(false);

  /** Full (true) or half open (false): `startFull`'s state, until the user moves the sheet. */
  readonly expanded = linkedSignal(() => this.startFull());

  protected readonly copy = COPY.invoice.sheet;
  protected readonly bodyId = `fields-sheet-${++nextId}`;

  private readonly sheetRef = viewChild.required<ElementRef<HTMLElement>>('sheet');
  private readonly bodyRef = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private get sheet(): HTMLElement {
    return this.sheetRef().nativeElement;
  }

  /** The half-open top, in px from the container's top. */
  private half = 0;
  private drag: {
    pointerId: number;
    startY: number;
    startTop: number;
    /** Where the finger has it now; null until it moved past the slop. */
    top: number | null;
  } | null = null;
  /** The click that follows a drag is not a toggle. */
  private suppressClick = false;

  constructor() {
    // Capture: before the field's own click handler (a select opens its list there).
    afterNextRender(() => {
      const body = this.bodyRef().nativeElement;
      const onClick = () => this.onBodyClick();
      body.addEventListener('click', onClick, { capture: true });
      this.destroyRef.onDestroy(() =>
        body.removeEventListener('click', onClick, { capture: true }),
      );
    });
    // After render: the sheet and the anchor are both in the DOM.
    afterRenderEffect((onCleanup) => {
      const anchor = this.anchor();
      if (!anchor || typeof ResizeObserver === 'undefined') return;
      const container = anchor.offsetParent;
      const observer = new ResizeObserver(() => this.measure(anchor));
      observer.observe(anchor);
      if (container) observer.observe(container);
      this.measure(anchor);
      onCleanup(() => observer.disconnect());
    });
    effect((onCleanup) => {
      const anchor = this.anchor();
      if (!anchor) return;
      anchor.inert = this.expanded();
      onCleanup(() => (anchor.inert = false));
    });
  }

  toggle(): void {
    this.expanded.update((full) => !full);
  }

  /**
   * Written straight to the element's style, not through a signal: a ResizeObserver callback runs
   * before paint, so the sheet is never painted at a stale height.
   */
  private measure(anchor: HTMLElement): void {
    const sheet = this.sheet;
    const container = anchor.offsetParent as HTMLElement | null;
    this.half = halfTop(
      anchor.offsetTop + anchor.offsetHeight,
      container?.clientHeight ?? Number.POSITIVE_INFINITY,
    );
    // A new measure never animates, only the user's moves do: no slide-in on open, and no
    // transition started from a ResizeObserver callback, which WebKit may leave at its first frame
    // (seen under reduced motion, where base.css gives every transition 0.01ms). The style read
    // applies the new top while transitions are off.
    sheet.style.transitionProperty = 'none';
    sheet.style.setProperty('--fs-half', `${this.half}px`);
    void getComputedStyle(sheet).insetBlockStart;
    sheet.style.removeProperty('transition-property');
  }

  // ---- Drag ----------------------------------------------------------------------------------

  protected onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.suppressClick = false;
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture?.(event.pointerId);
    this.drag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTop: this.sheet.offsetTop,
      top: null,
    };
  }

  protected onPointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dy = event.clientY - drag.startY;
    if (drag.top === null && Math.abs(dy) < DRAG_SLOP) return;
    const sheet = this.sheet;
    if (drag.top === null) {
      // Straight on the element, like the top below: the sheet follows the finger at once.
      sheet.classList.add('is-dragging');
    }
    drag.top = dragTop(drag.startTop, dy, this.half);
    sheet.style.insetBlockStart = `${drag.top}px`;
  }

  protected onPointerUp(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    this.drag = null;
    if (drag.top === null) return;
    // A pointercancel has no click after it.
    this.suppressClick = event.type === 'pointerup';
    const sheet = this.sheet;
    sheet.classList.remove('is-dragging');
    const full = snapFull(drag.top, this.half);
    if (full === this.expanded()) {
      // Back to the state it was in: nothing renders, so let go of the dragged top now.
      sheet.style.removeProperty('inset-block-start');
      return;
    }
    this.expanded.set(full);
    // Once the new state's class is on, let go of the dragged top: the sheet moves from where the
    // finger left it to the state's place.
    afterNextRender(() => sheet.style.removeProperty('inset-block-start'), {
      injector: this.injector,
    });
  }

  protected onHandleClick(): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    this.toggle();
  }

  // ---- Focus ---------------------------------------------------------------------------------

  /** A pointer is down in the body: the focus it gives opens the sheet on its click, not before. */
  protected pointerPending = false;

  /**
   * Focus from the keyboard opens the sheet now. Focus from a pointer comes on its press, and
   * moving the field then would take it from under the pointer, so the click that follows does.
   */
  protected onFocusIn(event: FocusEvent): void {
    if (this.expanded() || this.pointerPending) return;
    const target = event.target as HTMLElement | null;
    if (target?.matches(FIELD_SELECTOR)) this.openFullNow(target);
  }

  private onBodyClick(): void {
    this.pointerPending = false;
    const active = document.activeElement as HTMLElement | null;
    if (this.expanded() || !active?.matches(FIELD_SELECTOR)) return;
    if (this.bodyRef().nativeElement.contains(active)) this.openFullNow(active);
  }

  /**
   * Full at once, without a move: a select opens its list on the click and places it against the
   * field (appended to body), so the field must already be in its final place. The class binding
   * catches up on the next render.
   */
  private openFullNow(target: HTMLElement): void {
    this.expanded.set(true);
    const sheet = this.sheet;
    sheet.style.transitionProperty = 'none';
    sheet.classList.add('is-full');
    // The body grew upwards; keep the field in its visible part, above the bar.
    target.scrollIntoView({ block: 'nearest' });
    void getComputedStyle(sheet).insetBlockStart;
    sheet.style.removeProperty('transition-property');
  }
}
