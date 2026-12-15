import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { COPY } from '../../../core/copy/he';
import { WfDialog } from '../dialog/wf-dialog';

/**
 * Confirmation dialog on `wf-dialog`: a title, a message, a confirm button and a cancel button.
 *
 * Controlled like `wf-dialog`: the parent owns `open` and `busy`. `confirmed` and `cancelled` only
 * report what the user did; the parent runs the action and closes the dialog. While `busy`, both
 * buttons, the close button and Esc are blocked, so an action can't be sent twice or abandoned.
 *
 * Extra content (rich text, a field) goes in the default slot, after `message`.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [WfDialog],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmDialog {
  readonly open = input(false);
  readonly header = input.required<string>();
  /** Plain-text message. Leave empty when the default slot carries the text. */
  readonly message = input('');
  readonly confirmLabel = input.required<string>();
  /** PrimeIcons class of the confirm button, e.g. `pi pi-trash`. */
  readonly confirmIcon = input('pi pi-check');
  readonly confirmSeverity = input<'primary' | 'danger'>('primary');
  readonly cancelLabel = input<string>(COPY.common.cancel);
  /** The action is running: spinner on confirm, everything that closes or confirms is blocked. */
  readonly busy = input(false);
  /** Confirm is not allowed yet (e.g. a required field is empty). */
  readonly confirmDisabled = input(false);
  /** CSS width; capped by the viewport. */
  readonly width = input('min(400px, calc(100vw - 32px))');

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  // A second click can land before the re-render disables the buttons, so check the state here too.
  protected confirm(): void {
    if (this.busy() || this.confirmDisabled()) return;
    this.confirmed.emit();
  }

  protected cancel(): void {
    if (this.busy()) return;
    this.cancelled.emit();
  }
}
