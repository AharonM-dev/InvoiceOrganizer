import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { COPY } from '../../../core/copy/he';
import { Device } from '../../../layout/shell/device';
import { BottomSheet } from '../../../shared/ui/bottom-sheet/bottom-sheet';
import { Menu, MenuItem } from '../../../shared/ui/menu/menu';
import { periodLabel, pickerDetail } from '../data-access/period-format';
import type { PeriodDto } from '../data-access/period.models';
import { PeriodStore } from '../data-access/period.store';

/**
 * The period picker, home's h1: "נוב–דצמ 2026 ▾" (spec §4.1). Each period in the list
 * shows its state with the count ("16 חשבוניות · מוכנה לייצוא", spec §5.2 additions). A menu
 * from 768, a bottom sheet on a phone (spec §3: overlays). Choosing a period emits its start.
 */
@Component({
  selector: 'app-period-picker',
  imports: [NgTemplateOutlet, Menu, MenuItem, BottomSheet],
  template: `
    <div class="picker-anchor">
      <h1 class="picker-heading">
        <button
          #trigger
          type="button"
          class="picker-trigger"
          [attr.aria-haspopup]="device.phone() ? 'dialog' : 'menu'"
          [attr.aria-expanded]="device.phone() ? sheetOpen() : menu.isOpen()"
          [attr.aria-controls]="device.phone() ? null : menu.id"
          (click)="onTrigger(trigger)"
          (keydown)="onTriggerKeydown($event, trigger)"
        >
          <span>{{ store.label() }}</span>
          <i class="pi pi-chevron-down" aria-hidden="true"></i>
        </button>
      </h1>

      <app-menu #menu class="picker-menu" [label]="copy.picker">
        @for (p of store.periods(); track p.start) {
          <button
            appMenuItem
            type="button"
            class="picker-item"
            [attr.aria-current]="p.start === store.selected()?.start ? 'true' : null"
            (click)="choose(p)"
          >
            <ng-container *ngTemplateOutlet="itemText; context: { $implicit: p }" />
          </button>
        }
      </app-menu>
    </div>

    <app-bottom-sheet
      [open]="sheetOpen()"
      [label]="copy.picker"
      (closeRequest)="sheetOpen.set(false)"
    >
      @for (p of store.periods(); track p.start) {
        <button
          type="button"
          class="wf-sheet-action picker-item"
          [attr.aria-current]="p.start === store.selected()?.start ? 'true' : null"
          (click)="choose(p)"
        >
          <ng-container *ngTemplateOutlet="itemText; context: { $implicit: p }" />
        </button>
      }
    </app-bottom-sheet>

    <ng-template #itemText let-p>
      <span class="picker-item-text">
        <span class="picker-item-label">{{ label(p) }}</span>
        <span class="picker-item-detail">{{ detail(p) }}</span>
      </span>
      @if (p.start === store.selected()?.start) {
        <i class="pi pi-check picker-item-check" aria-hidden="true"></i>
      }
    </ng-template>
  `,
  styleUrl: './period-picker.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeriodPicker {
  protected readonly store = inject(PeriodStore);
  protected readonly device = inject(Device);
  protected readonly copy = COPY.period;

  /** The start of the chosen period. */
  readonly chosen = output<string>();

  protected readonly sheetOpen = signal(false);
  private readonly menu = viewChild.required(Menu);

  protected label(p: PeriodDto): string {
    return periodLabel(p.start, p.end);
  }

  protected detail(p: PeriodDto): string {
    return pickerDetail(p);
  }

  protected onTrigger(trigger: HTMLElement): void {
    if (this.device.phone()) this.sheetOpen.set(true);
    else this.menu().toggle(trigger);
  }

  protected onTriggerKeydown(event: KeyboardEvent, trigger: HTMLElement): void {
    if (!this.device.phone()) this.menu().onTriggerKeydown(event, trigger);
  }

  protected choose(p: PeriodDto): void {
    this.sheetOpen.set(false);
    this.chosen.emit(p.start);
  }
}
