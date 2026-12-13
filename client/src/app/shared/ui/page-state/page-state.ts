import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** What the area is showing instead of its content. */
export type PageStateKind = 'loading' | 'empty' | 'error';

/**
 * hero: a full-page card with a heading, a large accent icon and actions (Dashboard, Reports).
 * centered-row: a page-level loading line in the middle of the page (Dashboard, Review).
 * stack: a centred column inside a section or pane (document viewer, Settings lists).
 * row: a start-aligned line inside a list or form (Upload's pending panel, invoice form).
 */
export type PageStateLayout = 'hero' | 'centered-row' | 'stack' | 'row';

/**
 * The loading, empty or error state that stands in for a page's or section's content.
 *
 * It owns the structure (icon, optional heading, message, projected actions) and the live region:
 * loading and empty are a polite `status`, an error is an `alert`. The icon is decorative.
 *
 * The host is the flex container, so a placement adjusts padding, gap or size with a class on
 * `<app-page-state>`. The icon size and the hero message width come from
 * `--app-page-state-icon-size` and `--app-page-state-message-max-width`.
 */
@Component({
  selector: 'app-page-state',
  templateUrl: './page-state.html',
  styleUrl: './page-state.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.data-state]': 'state()',
    '[attr.data-layout]': 'layout()',
    '[attr.role]': "state() === 'error' ? 'alert' : 'status'",
    '[attr.aria-live]': "state() === 'error' ? 'assertive' : 'polite'",
  },
})
export class PageState {
  readonly state = input.required<PageStateKind>();
  readonly layout = input<PageStateLayout>('hero');
  /** A PrimeIcons class such as `pi-receipt`. Loading always shows the spinner. */
  readonly icon = input<string>();
  /** Shown as an h2; only the hero layout uses one today. */
  readonly heading = input<string>();
  readonly message = input<string>();

  protected readonly iconClass = computed(() => {
    if (this.state() === 'loading') return 'pi-spin pi-spinner';
    return this.icon() ?? (this.state() === 'error' ? 'pi-exclamation-circle' : null);
  });
}
