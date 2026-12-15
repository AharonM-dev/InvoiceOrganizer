import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { COPY } from '../../core/copy/he';
import { Menu, MenuItem } from '../../shared/ui/menu/menu';
import { Device } from '../shell/device';
import { CaptureInputs } from './capture-inputs';

/**
 * The capture action in the top bar, tablet and desktop (spec §3, §4.4):
 * - desktop with a mouse: "העלה חשבוניות" opens the file picker at once; the arrow beside it
 *   opens the menu (בחר קבצים · הזן ידנית, בלי קובץ);
 * - tablet, or any width with touch: the button opens the menu, with צלם חשבונית first when the
 *   device has a camera.
 */
@Component({
  selector: 'app-capture-button',
  imports: [RouterLink, Menu, MenuItem, CaptureInputs],
  templateUrl: './capture-button.html',
  styleUrl: './capture-button.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CaptureButton {
  protected readonly copy = COPY.capture;
  protected readonly device = inject(Device);
  private readonly menu = viewChild.required(Menu);

  constructor() {
    // The menu belongs to one layout; a resize into another one closes it.
    effect(() => {
      this.device.pickerFirst();
      this.device.phone();
      const menu = this.menu();
      untracked(() => menu.close(false));
    });
  }

  protected onMain(button: HTMLElement, inputs: CaptureInputs): void {
    if (this.device.pickerFirst()) inputs.pickFiles();
    else this.menu().toggle(button);
  }

  protected onMainKeydown(event: KeyboardEvent, button: HTMLElement): void {
    if (!this.device.pickerFirst()) this.menu().onTriggerKeydown(event, button);
  }
}
