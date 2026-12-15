import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  afterRenderEffect,
  effect,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { MessageService } from 'primeng/api';
import { Toast, ToastModule } from 'primeng/toast';
import { COPY } from '../../../core/copy/he';

let nextId = 0;

export type WfDialogVariant = 'modal' | 'sheet';

/**
 * Modal dialog on the native `<dialog>` element (`showModal()`): top layer, inert page, focus
 * return and `aria-modal` come from the browser.
 *
 * Controlled: the parent owns `open`. When the user asks to close (Esc or the close button) the
 * dialog emits `closeRequest` and the parent sets `open` to false. While `busy` is true, those
 * requests are ignored and the close button is disabled.
 *
 * Content: the default slot is the scrollable body; an element with `wfDialogFooter` goes to the
 * footer, and one with `wfDialogHeader` (phrasing content, e.g. a `<span>`) goes into the title
 * heading after `header`, for a richer title.
 *
 * Variants:
 * - `modal` (default): centred box, closed by Esc or the close button only (like p-dialog).
 * - `sheet`: full-height side sheet at the inline-end edge (the left in RTL) that slides in, for
 *   content that needs the height (the document viewer). A click on the backdrop also asks to
 *   close (like p-drawer). `width` is its inline size.
 *
 * Top layer: the open dialog sits above everything rendered outside it, including PrimeNG overlays
 * appended to `body` and the page's `p-toast`. So:
 * - Floating PrimeNG components inside the dialog (p-select, p-datepicker, ...) must use
 *   `[appendTo]="dialog.overlayHost"` (template ref on `<wf-dialog #dialog>`).
 * - While open, the dialog renders its own `p-toast` for `toastKey` (default: no key, like the
 *   page's), so messages added meanwhile show above the dialog. styles/primeng-residual.css hides
 *   the page's copies.
 */
@Component({
  // The plan names this shell `wf-dialog` (FRONTEND_DESIGN_PLAN.md D4c), after the `.wf-*` primitives.
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'wf-dialog',
  standalone: true,
  imports: [ToastModule],
  templateUrl: './wf-dialog.html',
  styleUrl: './wf-dialog.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    // On the document, not the dialog: focus can drop to <body> (e.g. when the focused field is
    // disabled while busy), and an Esc from there never reaches the dialog.
    '(document:keydown.escape)': 'onEscape($event)',
  },
})
export class WfDialog {
  readonly open = input(false);
  readonly header = input('');
  readonly closable = input(true);
  /** Blocks closing (Esc, close button) while an async action runs. */
  readonly busy = input(false);
  /** CSS width; capped by the viewport. */
  readonly width = input('480px');
  readonly closeLabel = input<string>(COPY.common.dismiss);
  /** Key of the page toast to mirror while open; `undefined` = messages without a key. */
  readonly toastKey = input<string | undefined>(undefined);
  readonly toastPosition = input<Toast['position']>('bottom-center');
  readonly variant = input<WfDialogVariant>('modal');

  readonly closeRequest = output<void>();

  /**
   * Target for `[appendTo]` of floating components inside the dialog: a zero-size `position: fixed`
   * box at the viewport origin, inside the dialog's top-layer subtree. PrimeNG positions overlays in
   * viewport coordinates, and the dialog's `overflow` does not clip a fixed child (the open dialog
   * has no transform, so the viewport stays the containing block). Created eagerly so it can be
   * bound before this component's view exists.
   */
  readonly overlayHost: HTMLElement = createOverlayHost(inject(DOCUMENT));

  /** The toast mirror needs the page's MessageService; without one (no toasts on the page) skip it. */
  protected readonly hasMessages = inject(MessageService, { optional: true }) !== null;

  protected readonly titleId = `wf-dialog-title-${++nextId}`;
  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  /** Whether the current pointer press started on the backdrop (sheet light dismiss). */
  private pressOnBackdrop = false;

  constructor() {
    effect(() => {
      const dialog = this.dialogRef().nativeElement;
      if (this.overlayHost.parentNode !== dialog) dialog.append(this.overlayHost);
      const open = this.open();
      if (open && !dialog.open) {
        dialog.showModal();
        // showModal() focuses an [autofocus] element, else the first focusable one, which is the
        // close button in the header. The modal keeps p-dialog's order instead: the body, then the
        // footer. The sheet keeps the close button, like p-drawer (its body is a viewer's toolbar).
        if (this.variant() === 'modal' && !dialog.querySelector('[autofocus]')) focusFirst(dialog);
      } else if (!open && dialog.open) {
        dialog.close();
      }
    });

    // A focused control that gets disabled while busy drops focus to <body>. When the action ends
    // (e.g. with an error shown inside), bring focus back so Tab and the screen reader stay here.
    afterRenderEffect(() => {
      if (!this.open() || this.busy()) return;
      const dialog = this.dialogRef().nativeElement;
      if (dialog.open && !dialog.contains(dialog.ownerDocument.activeElement)) focusFirst(dialog);
    });
  }

  protected requestClose(): void {
    if (this.closable() && !this.busy()) this.closeRequest.emit();
  }

  /**
   * Esc. With `closedby="none"` the browser neither closes the dialog nor fires `cancel`, so Esc is
   * handled here. An Esc already handled inside (e.g. closing an open p-select) is skipped.
   */
  protected onEscape(event: Event): void {
    if (event.defaultPrevented || !this.open() || !this.dialogRef().nativeElement.open) return;
    event.preventDefault();
    this.requestClose();
  }

  /**
   * Tab from the last stop (Shift+Tab from the first) wraps around. The page is inert, but without
   * this Chrome moves focus out to the browser's own UI; p-dialog wrapped, so keep that.
   */
  protected onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const dialog = this.dialogRef().nativeElement;
    const stops = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.getClientRects().length > 0,
    );
    const active = dialog.ownerDocument.activeElement;
    const target = event.shiftKey
      ? active === stops[0] || active === dialog
        ? stops.at(-1)
        : undefined
      : active === stops.at(-1)
        ? stops[0]
        : undefined;
    if (target) {
      event.preventDefault();
      target.focus();
    }
  }

  /**
   * Sheet only: a click on the backdrop asks to close. A click on the backdrop targets the dialog
   * itself, outside its box. The press must start there too, so a text selection dragged out of
   * the sheet does not close it.
   */
  protected onPointerDown(event: PointerEvent): void {
    this.pressOnBackdrop = this.isBackdropEvent(event);
  }

  protected onClick(event: MouseEvent): void {
    const fromBackdrop = this.pressOnBackdrop && this.isBackdropEvent(event);
    this.pressOnBackdrop = false;
    if (fromBackdrop && this.variant() === 'sheet') this.requestClose();
  }

  private isBackdropEvent(event: MouseEvent): boolean {
    const dialog = this.dialogRef().nativeElement;
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    );
  }

  /** Browsers without `closedby` still fire `cancel` on Esc: keep the dialog open, the parent decides. */
  protected onCancel(event: Event): void {
    event.preventDefault();
  }

  /**
   * A close we did not ask for (e.g. Chrome's close watcher closes the dialog on a second Esc even
   * when `cancel` is prevented). Keep the dialog in sync with `open`.
   */
  protected onNativeClose(): void {
    const dialog = this.dialogRef().nativeElement;
    // `close` fires a task after the element closes. If it is open again by then (closed and
    // reopened in one turn), the event is stale: acting on it would close the new dialog.
    if (!this.open() || dialog.open) return;
    if (this.busy() || !this.closable()) {
      dialog.showModal();
    } else {
      this.closeRequest.emit();
    }
  }
}

/** Focus the first stop of the body, else of the footer (p-dialog's order). */
function focusFirst(dialog: HTMLDialogElement): void {
  const first =
    dialog.querySelector('.wf-dialog-body')?.querySelector<HTMLElement>(FOCUSABLE) ??
    dialog.querySelector('.wf-dialog-footer')?.querySelector<HTMLElement>(FOCUSABLE);
  first?.focus();
}

function createOverlayHost(doc: Document): HTMLElement {
  const host = doc.createElement('div');
  host.className = 'wf-dialog-overlay-host';
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0';
  return host;
}

const FOCUSABLE =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';
