import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { COPY } from '../../core/copy/he';
import { Brand } from '../../shared/ui/brand/brand';

/**
 * Page shell of the login and register screens: one column on the page background, the brand
 * (a link back to the landing page) above one card that holds the form (REDESIGN_SPEC §4.6).
 *
 * The page's own content (heading, form, footer link) goes in the default slot, directly inside
 * the card, so the card's flex gap spaces it. `compact` tightens that spacing for the longer
 * register form.
 */
@Component({
  selector: 'app-auth-layout',
  imports: [Brand, RouterLink],
  templateUrl: './auth-layout.html',
  styleUrl: './auth-layout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-compact]': 'compact()' },
})
export class AuthLayout {
  readonly compact = input(false, { transform: booleanAttribute });

  protected readonly copy = COPY.layout.authLayout;
}
