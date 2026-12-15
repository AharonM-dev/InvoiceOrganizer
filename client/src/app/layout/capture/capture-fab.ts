import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { COPY } from '../../core/copy/he';
import { BottomSheet } from '../../shared/ui/bottom-sheet/bottom-sheet';
import { Device } from '../shell/device';
import { ShellState } from '../shell/shell-state';
import { CaptureInputs } from './capture-inputs';

/**
 * The phone's capture action (spec §4.4, B3 §1.1): a floating button at the bottom inline-end
 * corner, above the safe area, that opens a sheet: צלם חשבונית (with touch and a camera) · בחר
 * קבצים · הזן ידנית, בלי קובץ.
 *
 * Shown below 768 only (CSS). Not on an invoice; while a sheet is open or the keyboard is up it
 * fades out but stays in the page, so focus can come back to it when its sheet closes.
 */
@Component({
  selector: 'app-capture-fab',
  imports: [RouterLink, BottomSheet, CaptureInputs],
  templateUrl: './capture-fab.html',
  styleUrl: './capture-fab.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CaptureFab {
  protected readonly copy = COPY.capture;
  protected readonly device = inject(Device);
  protected readonly state = inject(ShellState);

  constructor() {
    // The sheet is the phone's; growing past 768 closes it.
    effect(() => {
      if (!this.device.phone()) this.state.captureSheetOpen.set(false);
    });
  }

  protected open(): void {
    this.state.captureSheetOpen.set(true);
  }

  protected close(): void {
    this.state.captureSheetOpen.set(false);
  }

  /** Inside the click: the sheet closes and the picker or camera opens. */
  protected choose(inputs: CaptureInputs, what: 'photo' | 'files'): void {
    this.close();
    if (what === 'photo') inputs.takePhoto();
    else inputs.pickFiles();
  }
}
