import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The drawings of the set (spec §6: illustration). More come with their screens. */
export type IllustrationName = 'tray';

/**
 * A small line drawing for an empty state (spec §6): 2px ink stroke, round caps and joins, one
 * sunken fill. Decorative: hidden from assistive technology, so the text beside it carries the
 * meaning.
 *
 * - `tray`: an empty tray with a check, for "הכול מעודכן".
 */
@Component({
  selector: 'app-empty-illustration',
  template: `
    @switch (name()) {
      @case ('tray') {
        <svg viewBox="0 0 96 72" width="96" height="72" focusable="false">
          <path class="ill-fill" d="M14 44 H34 L38 52 H58 L62 44 H82 V62 H14 Z" />
          <path d="M14 44 L24 16 H72 L82 44 V62 H14 Z" />
          <path d="M14 44 H34 L38 52 H58 L62 44 H82" />
          <path d="M38 30 L45 37 L58 24" />
        </svg>
      }
    }
  `,
  styles: `
    :host {
      display: inline-block;
      line-height: 0;
    }
    svg {
      fill: none;
      stroke: var(--wf-text);
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .ill-fill {
      fill: var(--wf-surface-2);
      stroke: none;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
})
export class EmptyIllustration {
  readonly name = input<IllustrationName>('tray');
}
