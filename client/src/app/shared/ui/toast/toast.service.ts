import { Injectable, signal } from '@angular/core';

export type ToastTone = 'info' | 'error';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastInput {
  /** The message, e.g. "הועלתה". */
  text: string;
  /** A second, quieter line, e.g. the file name. */
  detail?: string;
  tone?: ToastTone;
  /** One action, e.g. "פתח"; choosing it closes the toast. */
  action?: ToastAction;
}

export interface Toast extends Required<Pick<ToastInput, 'text' | 'tone'>> {
  id: number;
  detail?: string;
  action?: ToastAction;
}

/** How long a toast stays: 4s (B3 §1), longer for an error so its reason can be read. */
export const TOAST_DURATION_MS: Record<ToastTone, number> = { info: 4000, error: 8000 };

/**
 * The app's global toasts (spec §4.4: "הועלתה · פתח"), shown by `app-toast-host`.
 *
 * Its own service, not PrimeNG's MessageService: Settings keeps its own `p-toast` and wf-dialog
 * mirrors the page's, and neither should see these. A toast closes by itself after
 * TOAST_DURATION_MS, except while the pointer is over it or focus is inside it (B3 §1: "stays while
 * it has focus"); the timer starts again when they leave.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly list = signal<Toast[]>([]);
  readonly toasts = this.list.asReadonly();

  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  show(input: ToastInput): number {
    const toast: Toast = {
      id: this.nextId++,
      text: input.text,
      detail: input.detail,
      tone: input.tone ?? 'info',
      action: input.action,
    };
    this.list.update((list) => [...list, toast]);
    this.resume(toast.id);
    return toast.id;
  }

  dismiss(id: number): void {
    this.pause(id);
    this.list.update((list) => list.filter((t) => t.id !== id));
  }

  /**
   * Closes every toast and stops their timers. Called on a change of signed-in user by
   * CaptureService (layout/capture), which the shell always creates; shared/ui can't watch the
   * user itself. A new caller that shows a toast after a wait must also stop on that change.
   */
  clear(): void {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers.clear();
    this.list.set([]);
  }

  /** Runs the toast's action and closes it. */
  act(id: number): void {
    const toast = this.list().find((t) => t.id === id);
    this.dismiss(id);
    toast?.action?.run();
  }

  /** Stops the toast's timer (pointer over it, focus inside it). */
  pause(id: number): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
  }

  /** Starts the toast's timer again from its full duration. */
  resume(id: number): void {
    const toast = this.list().find((t) => t.id === id);
    if (!toast) return;
    this.pause(id);
    this.timers.set(
      id,
      setTimeout(() => this.dismiss(id), TOAST_DURATION_MS[toast.tone]),
    );
  }
}
