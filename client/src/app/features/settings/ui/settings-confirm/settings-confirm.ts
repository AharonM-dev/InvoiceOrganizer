import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { COPY } from '../../../../core/copy/he';
import { BottomSheet } from '../../../../shared/ui/bottom-sheet/bottom-sheet';
import { WfDialog } from '../../../../shared/ui/dialog/wf-dialog';

/**
 * A delete confirmation for settings (B3 §9): a centred dialog up to 440 wide, or with `sheet` (a
 * phone) a bottom sheet with two full-width actions, the dangerous one last. The dialog is
 * `app-confirm-dialog`'s, on wf-dialog, with the close button named "סגור" (D-25).
 *
 * Controlled like `app-confirm-dialog`: the parent owns `open` and `busy`, runs the action and
 * closes it. While `busy`, nothing closes or confirms. Extra content (a field, a second line) goes
 * in the default slot, after `message`.
 */
@Component({
  selector: 'app-settings-confirm',
  imports: [NgTemplateOutlet, BottomSheet, WfDialog],
  template: `
    <!-- Projected once, shown in whichever container is on screen. -->
    <ng-template #body><ng-content /></ng-template>

    @if (sheet()) {
      <app-bottom-sheet
        [open]="open()"
        [label]="header()"
        [closeLabel]="closeLabel"
        (closeRequest)="cancel()"
      >
        <h2 class="confirm-sheet-title">{{ header() }}</h2>
        @if (message()) {
          <p class="confirm-sheet-message">{{ message() }}</p>
        }
        <ng-container [ngTemplateOutlet]="body" />
        <div class="confirm-sheet-actions">
          <button type="button" class="wf-btn wf-btn-ghost" [disabled]="busy()" (click)="cancel()">
            {{ cancelLabel }}
          </button>
          <button
            type="button"
            class="wf-btn wf-btn-danger"
            [disabled]="busy() || confirmDisabled()"
            (click)="confirm()"
          >
            <i [class]="busy() ? 'pi pi-spinner pi-spin' : 'pi pi-trash'" aria-hidden="true"></i>
            {{ confirmLabel() }}
          </button>
        </div>
      </app-bottom-sheet>
    } @else {
      <wf-dialog
        [open]="open()"
        [header]="header()"
        width="min(440px, calc(100vw - 32px))"
        [busy]="busy()"
        [closeLabel]="closeLabel"
        (closeRequest)="cancel()"
      >
        @if (message()) {
          <p class="confirm-message">{{ message() }}</p>
        }
        <ng-container [ngTemplateOutlet]="body" />
        <div wfDialogFooter class="wf-modal-actions">
          <button
            type="button"
            class="wf-btn wf-btn-danger"
            [disabled]="busy() || confirmDisabled()"
            (click)="confirm()"
          >
            <i [class]="busy() ? 'pi pi-spinner pi-spin' : 'pi pi-trash'" aria-hidden="true"></i>
            {{ confirmLabel() }}
          </button>
          <button type="button" class="wf-btn wf-btn-ghost" [disabled]="busy()" (click)="cancel()">
            <i class="pi pi-times" aria-hidden="true"></i>
            {{ cancelLabel }}
          </button>
        </div>
      </wf-dialog>
    }
  `,
  styleUrl: './settings-confirm.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsConfirm {
  readonly open = input(false);
  readonly sheet = input(false);
  readonly header = input.required<string>();
  readonly message = input('');
  readonly confirmLabel = input.required<string>();
  readonly busy = input(false);
  readonly confirmDisabled = input(false);

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  protected readonly cancelLabel = COPY.common.cancel;
  /** D-25: "סגור". `common.close` still says "סגירה" until the T-8 batch changes it. */
  protected readonly closeLabel = COPY.common.dismiss;

  // A second tap can land before the re-render disables the buttons, so check the state here too.
  protected confirm(): void {
    if (this.busy() || this.confirmDisabled()) return;
    this.confirmed.emit();
  }

  protected cancel(): void {
    if (this.busy()) return;
    this.cancelled.emit();
  }
}
