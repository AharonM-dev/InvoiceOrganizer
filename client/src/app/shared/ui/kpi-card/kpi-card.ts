import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** number: an amount or a count (tabular figures). text: a name, such as the top category. */
export type KpiCardKind = 'number' | 'text';

/** danger: the value itself reports a problem, such as a budget overrun. */
export type KpiCardTone = 'default' | 'danger';

/**
 * A KPI tile: a label, a value, an optional slot and an optional sub-line, on a `.wf-surface` card.
 *
 * The caller formats the value (currency pipe, `—` for no data) and passes the result in.
 * Projected content (a `.wf-tag`, a link styled as a tag, or a small row of them) sits between
 * the value and the sub-line, at the card's start edge. Its own styles stay with the caller.
 *
 * A placement that needs another value style sets these custom properties on `<app-kpi-card>`:
 * `--app-kpi-card-value-size` (number values), `--app-kpi-card-value-offset` (space above the value)
 * and `--app-kpi-card-value-white-space` (number values; `normal` lets a long value wrap).
 */
@Component({
  selector: 'app-kpi-card',
  templateUrl: './kpi-card.html',
  styleUrl: './kpi-card.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'wf-surface' },
})
export class KpiCard {
  readonly label = input.required<string>();
  readonly value = input<string | number | null>(null);
  readonly kind = input<KpiCardKind>('number');
  readonly tone = input<KpiCardTone>('default');
  readonly sub = input<string>();
}
