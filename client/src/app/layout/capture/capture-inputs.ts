import { ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { CAPTURE_ACCEPT, CaptureService } from './capture.service';

/**
 * The two hidden file inputs behind the capture action: one for files (several at once) and one
 * that opens the camera (`capture="environment"`, spec §4.4). Upload starts on selection.
 * `pickFiles()` and `takePhoto()` must run inside the user's click, or the browser blocks them.
 */
@Component({
  selector: 'app-capture-inputs',
  template: `
    <input #files type="file" multiple [accept]="accept" hidden (change)="onPicked($event)" />
    <input
      #camera
      type="file"
      accept="image/*"
      capture="environment"
      hidden
      (change)="onPicked($event)"
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
})
export class CaptureInputs {
  protected readonly accept = CAPTURE_ACCEPT;
  private readonly capture = inject(CaptureService);
  private readonly files = viewChild.required<ElementRef<HTMLInputElement>>('files');
  private readonly camera = viewChild.required<ElementRef<HTMLInputElement>>('camera');

  pickFiles(): void {
    this.files().nativeElement.click();
  }

  takePhoto(): void {
    this.camera().nativeElement.click();
  }

  protected onPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    // Clear it, so picking the same file again fires `change`.
    input.value = '';
    if (files.length) void this.capture.uploadFiles(files);
  }
}
