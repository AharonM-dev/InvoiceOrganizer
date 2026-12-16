import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  input,
  output,
  viewChild,
} from '@angular/core';
import { COPY } from '../../../core/copy/he';

/**
 * Bottom sheet for the phone (spec §3; B3 §9: the avatar, capture and later the period picker and
 * filters). Built on the native `<dialog>` with `showModal()`, like `wf-dialog`: top layer, inert
 * page, focus kept inside and returned to the opener on close all come from the browser.
 *
 * Controlled: the parent owns `open`. Esc, a click on the backdrop and the close button emit
 * `closeRequest`; the parent sets `open` to false.
 *
 * - The close button is for screen readers (B3 §9). Below 560px of height (a phone on its side)
 *   the sheet takes the full height and the button shows.
 * - The bottom padding clears the safe area (the iPhone home indicator).
 * - It slides up; under prefers-reduced-motion it just appears (base.css).
 *
 * Content: projected. Rows use the global `.wf-sheet-action` class (styles/primitives.css).
 */
@Component({
  selector: 'app-bottom-sheet',
  template: `
    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the click is the backdrop dismiss; Esc (onEscape) and the close button are its keyboard path, and showModal() moves focus inside -->
    <dialog
      #dialog
      class="wf-sheet"
      closedby="none"
      [attr.aria-label]="label()"
      (pointerdown)="onPointerDown($event)"
      (click)="onClick($event)"
      (cancel)="$event.preventDefault()"
      (close)="onNativeClose()"
    >
      <div class="wf-sheet-handle" aria-hidden="true"></div>
      <div class="wf-sheet-body">
        <ng-content />
      </div>
      <button
        type="button"
        class="wf-sheet-close"
        [attr.aria-label]="closeLabel()"
        (click)="closeRequest.emit()"
      >
        <i class="pi pi-times" aria-hidden="true"></i>
      </button>
    </dialog>
  `,
  styleUrl: './bottom-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onEscape($event)',
  },
})
export class BottomSheet {
  readonly open = input(false);
  /** Accessible name of the sheet. */
  readonly label = input.required<string>();
  readonly closeLabel = input<string>(COPY.common.dismiss);

  readonly closeRequest = output<void>();

  private readonly dialogRef = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private pressOnBackdrop = false;

  constructor() {
    effect(() => {
      const dialog = this.dialogRef().nativeElement;
      const open = this.open();
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    });
  }

  /** On the document: with `closedby="none"` the browser leaves Esc to us. */
  protected onEscape(event: Event): void {
    if (event.defaultPrevented || !this.open() || !this.dialogRef().nativeElement.open) return;
    event.preventDefault();
    this.closeRequest.emit();
  }

  /** A click on the backdrop targets the dialog itself, outside its box; the press must start there. */
  protected onPointerDown(event: PointerEvent): void {
    this.pressOnBackdrop = this.isBackdropEvent(event);
  }

  protected onClick(event: MouseEvent): void {
    const fromBackdrop = this.pressOnBackdrop && this.isBackdropEvent(event);
    this.pressOnBackdrop = false;
    if (fromBackdrop) this.closeRequest.emit();
  }

  /** A close the parent did not ask for (e.g. the browser's close watcher): tell the parent. */
  protected onNativeClose(): void {
    if (this.open() && !this.dialogRef().nativeElement.open) this.closeRequest.emit();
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
}
