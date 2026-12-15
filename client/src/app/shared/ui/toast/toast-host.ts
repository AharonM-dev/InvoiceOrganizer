import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { COPY } from '../../../core/copy/he';
import { ToastService } from './toast.service';

/**
 * Renders the global toasts (ToastService) in one live region. Place it once per shell.
 *
 * Position (B5 #19): the bottom corner on the inline-end side (the left in RTL); on a phone the
 * bottom edge beside the floating capture button, not over it.
 */
@Component({
  selector: 'app-toast-host',
  template: `
    <div class="wf-toasts" role="status" aria-live="polite">
      @for (toast of toasts(); track toast.id) {
        <div
          class="wf-toast"
          [class.wf-toast-error]="toast.tone === 'error'"
          (pointerenter)="service.pause(toast.id)"
          (pointerleave)="service.resume(toast.id)"
          (focusin)="service.pause(toast.id)"
          (focusout)="onFocusOut($event, toast.id)"
        >
          <i
            class="pi wf-toast-icon"
            [class.pi-check-circle]="toast.tone === 'info'"
            [class.pi-exclamation-circle]="toast.tone === 'error'"
            aria-hidden="true"
          ></i>
          <div class="wf-toast-text">
            <span class="wf-toast-message">{{ toast.text }}</span>
            @if (toast.detail) {
              <span class="wf-toast-detail" dir="auto">{{ toast.detail }}</span>
            }
          </div>
          @if (toast.action; as action) {
            <button type="button" class="wf-toast-action" (click)="service.act(toast.id)">
              {{ action.label }}
            </button>
          }
          <button
            type="button"
            class="wf-toast-close"
            [attr.aria-label]="dismissLabel"
            (click)="service.dismiss(toast.id)"
          >
            <i class="pi pi-times" aria-hidden="true"></i>
          </button>
        </div>
      }
    </div>
  `,
  styleUrl: './toast-host.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToastHost {
  protected readonly service = inject(ToastService);
  protected readonly toasts = this.service.toasts;
  protected readonly dismissLabel = COPY.common.dismiss;

  /** Focus left the toast (not just moved between its buttons): its timer starts again. */
  protected onFocusOut(event: FocusEvent, id: number): void {
    const toast = event.currentTarget as HTMLElement;
    if (!toast.contains(event.relatedTarget as Node | null)) this.service.resume(id);
  }
}
