import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The four status colours (spec §5.4): one meaning each. */
export type StatusTone = 'neutral' | 'warn' | 'success' | 'danger';

/** The icon each tone shows unless the caller names another (PrimeIcons classes). */
const DEFAULT_ICON: Record<StatusTone, string> = {
  neutral: 'pi-circle',
  warn: 'pi-exclamation-triangle',
  success: 'pi-check',
  danger: 'pi-times-circle',
};

/**
 * A status as an icon and a word, never colour alone (spec §5.4, Q-05):
 * - neutral: a state with no action implied (בקריאה, לבדיקה, פתוחה, ממתינה לשליחה);
 * - warn (amber): only "something to check" (דברים לבדוק, השתנתה מאז הייצוא);
 * - success (green): fine (הכול תואם, מוכנה לייצוא, נשלחה לרו״ח);
 * - danger (red): only a failed read (לא הצלחנו לקרוא).
 *
 * The word is the projected content and is what a screen reader reads; the icon is decorative.
 */
@Component({
  selector: 'app-status-pill',
  template: `<i [class]="'pi ' + (icon() || defaultIcon[tone()])" aria-hidden="true"></i
    ><span class="status-pill-text"><ng-content /></span>`,
  styleUrl: './status-pill.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-tone]': 'tone()' },
})
export class StatusPill {
  readonly tone = input<StatusTone>('neutral');
  /** A PrimeIcons class such as `pi-clock`; each tone has a default. */
  readonly icon = input<string>('');

  protected readonly defaultIcon = DEFAULT_ICON;
}
