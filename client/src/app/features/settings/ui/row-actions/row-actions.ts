import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { COPY } from '../../../../core/copy/he';
import { BottomSheet } from '../../../../shared/ui/bottom-sheet/bottom-sheet';
import { Menu, MenuItem } from '../../../../shared/ui/menu/menu';

type RowAction = 'edit' | 'remove';

/**
 * The "⋯" button of a supplier or category row (B3 §7) and its two actions: a menu by the button
 * on tablet and desktop, a bottom sheet with `sheet` (a phone). 44px, like every touch target.
 */
@Component({
  selector: 'app-row-actions',
  imports: [BottomSheet, Menu, MenuItem],
  template: `
    <div class="row-actions">
      <button
        #trigger
        type="button"
        class="row-actions-trigger"
        [attr.aria-label]="label()"
        [attr.aria-haspopup]="sheet() ? 'dialog' : 'menu'"
        [attr.aria-expanded]="sheet() ? sheetOpen() : menu.isOpen()"
        [attr.aria-controls]="sheet() ? null : menu.id"
        (click)="onTrigger(trigger, menu)"
        (keydown)="onTriggerKeydown($event, trigger, menu)"
      >
        <i class="pi pi-ellipsis-h" aria-hidden="true"></i>
      </button>
      <app-menu #menu [label]="label()">
        <button appMenuItem type="button" (click)="edit.emit()">
          <i class="pi pi-pencil" aria-hidden="true"></i>
          <span>{{ editLabel() }}</span>
        </button>
        <button appMenuItem type="button" class="row-actions-danger" (click)="remove.emit()">
          <i class="pi pi-trash" aria-hidden="true"></i>
          <span>{{ removeLabel() }}</span>
        </button>
      </app-menu>
    </div>

    @if (sheet()) {
      <app-bottom-sheet
        [open]="sheetOpen()"
        [label]="label()"
        [closeLabel]="closeLabel"
        (closeRequest)="sheetOpen.set(false)"
      >
        <button type="button" class="wf-sheet-action" (click)="choose('edit')">
          <i class="pi pi-pencil" aria-hidden="true"></i>
          <span>{{ editLabel() }}</span>
        </button>
        <button type="button" class="wf-sheet-action row-actions-danger" (click)="choose('remove')">
          <i class="pi pi-trash" aria-hidden="true"></i>
          <span>{{ removeLabel() }}</span>
        </button>
      </app-bottom-sheet>
    }
  `,
  styleUrl: './row-actions.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RowActions {
  /** Accessible name of the button, naming the row, e.g. "פעולות עבור ספק לדוגמה". */
  readonly label = input.required<string>();
  readonly editLabel = input.required<string>();
  readonly removeLabel = input.required<string>();
  /** A bottom sheet instead of the menu (a phone). */
  readonly sheet = input(false);

  /** "סגור" (D-25), like the other sheets and dialogs on the settings screen. */
  protected readonly closeLabel = COPY.common.dismiss;

  readonly edit = output<void>();
  readonly remove = output<void>();

  protected readonly sheetOpen = signal(false);
  private readonly injector = inject(Injector);

  protected onTrigger(trigger: HTMLElement, menu: Menu): void {
    if (this.sheet()) this.sheetOpen.set(true);
    else menu.toggle(trigger);
  }

  protected onTriggerKeydown(event: KeyboardEvent, trigger: HTMLElement, menu: Menu): void {
    if (!this.sheet()) menu.onTriggerKeydown(event, trigger);
  }

  /**
   * Closes this sheet first and reports the choice after that render, so the next layer (the edit
   * sheet, the confirmation) opens on its own and returns focus to the "⋯" button when it closes.
   */
  protected choose(action: RowAction): void {
    this.sheetOpen.set(false);
    afterNextRender(() => (action === 'edit' ? this.edit : this.remove).emit(), {
      injector: this.injector,
    });
  }
}
