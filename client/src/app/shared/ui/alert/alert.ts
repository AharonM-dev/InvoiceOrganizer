import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { COPY } from '../../../core/copy/he';

export type AlertSeverity = 'error' | 'success';

/**
 * Inline page banner: an icon, the message (default slot) and an optional close button.
 *
 * An error is `role="alert"` and a success is `role="status"`, so a screen reader announces the
 * banner when it appears. The parent owns the message: with `dismissible`, the close button only
 * emits `closed` and the parent clears its own state.
 *
 * An action next to the message (a link back, a retry) goes in the `[alertAction]` slot, after
 * the message. The host is the flex row: a placement can restyle its radius, font size or
 * wrapping with a class on `<app-alert>`, and the close button's size with
 * `--app-alert-close-size`.
 */
@Component({
  selector: 'app-alert',
  templateUrl: './alert.html',
  styleUrl: './alert.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.role]': "severity() === 'error' ? 'alert' : 'status'",
    '[attr.data-severity]': 'severity()',
    '[class.is-dismissible]': 'dismissible()',
  },
})
export class Alert {
  readonly severity = input<AlertSeverity>('error');
  /** Show the close button; it emits `closed`. */
  readonly dismissible = input(false, { transform: booleanAttribute });
  /** Accessible name of the close button. */
  readonly closeLabel = input<string>(COPY.common.dismiss);

  readonly closed = output<void>();
}
