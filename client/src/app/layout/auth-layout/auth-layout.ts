import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';
import { COPY } from '../../core/copy/he';
import { Brand } from '../../shared/ui/brand/brand';

/**
 * Page shell of the login and register screens: the bordered two-pane panel, the brand at the
 * top of the form pane and the "how it works" pane.
 *
 * The page's own content (heading, form, footer link) goes in the default slot, directly inside
 * the form pane, so the pane's flex gap spaces it. `compact` tightens that spacing for the
 * longer register form.
 */
@Component({
  selector: 'app-auth-layout',
  imports: [Brand],
  templateUrl: './auth-layout.html',
  styleUrl: './auth-layout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-compact]': 'compact()' },
})
export class AuthLayout {
  readonly compact = input(false, { transform: booleanAttribute });

  protected readonly copy = COPY.layout.authLayout;
}
