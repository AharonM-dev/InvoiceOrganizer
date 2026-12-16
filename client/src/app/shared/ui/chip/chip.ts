import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * A small chip: an optional icon and a short word, e.g. a field's mark "מהמסמך" / "תוקן ידנית"
 * (S-02 level b). Neutral, with no status meaning: statuses use `app-status-pill` (spec §5.4).
 * The word is the projected content, and is what a screen reader reads; the icon is decorative.
 */
@Component({
  selector: 'app-chip',
  template: `@if (icon()) {
      <i [class]="'pi ' + icon()" aria-hidden="true"></i>
    }
    <span class="chip-text"><ng-content /></span>`,
  styleUrl: './chip.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Chip {
  /** A PrimeIcons class such as `pi-pencil`. */
  readonly icon = input<string>('');
}
