import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { COPY } from '../../../core/copy/he';
import {
  ChartColorsService,
  barValueLabels,
  comparisonBarData,
  comparisonBarOptions,
} from '../../../core/theme/chart-theme';
import { Device } from '../../../layout/shell/device';
import { ChartComponent } from '../../../shared/ui/chart/chart';
import { CollapsibleArea } from '../../../shared/ui/collapsible-area/collapsible-area';
import { PageState } from '../../../shared/ui/page-state/page-state';
import {
  comparisonPercent,
  formatIls,
  periodLabel,
  periodShortLabel,
} from '../data-access/period-format';
import { PeriodStore } from '../data-access/period.store';

/** A bar's value above it: whole shekels, so six of them fit side by side. */
const wholeIls = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'ILS',
  maximumFractionDigits: 0,
});

/**
 * Home's area 3, "בהשוואה לתקופות קודמות" (spec §4.1, §9 items 12 and 14): bars for up to six
 * periods, the one on screen last and in ink, hatched while it is still open; one sentence with
 * the change against the average of the earlier ones, over the same number of days. While the
 * period is open, each earlier bar shows those days dark and the rest light, with a line under
 * the chart that says so, so the sentence reads off the chart (D-30 A2). With no
 * earlier period, only the sentence. A list after the chart holds every value, at every width.
 * On a phone it folds into a row, and the bars carry no value labels (a tap shows the value).
 */
@Component({
  selector: 'app-comparison-area',
  imports: [ChartComponent, CollapsibleArea, PageState],
  template: `
    <app-collapsible-area
      [title]="copy.title"
      [summary]="sentence()"
      [collapsible]="device.phone()"
      key="home-comparison"
    >
      @switch (store.summaryLoad()) {
        @case ('loading') {
          <app-page-state state="loading" layout="row" />
        }
        @case ('error') {
          <app-page-state state="error" layout="row" [message]="loadFailed">
            <button type="button" class="wf-btn wf-btn-ghost" (click)="store.retrySummary()">
              {{ retry }}
            </button>
          </app-page-state>
        }
        @default {
          <p class="comparison-sentence">{{ sentence() }}</p>
          @if (hasChart()) {
            <app-chart
              class="comparison-chart"
              type="bar"
              height="200px"
              [data]="data()"
              [options]="options()"
              [plugins]="plugins()"
              [label]="copy.chartLabel"
            />
            @if (legend(); as line) {
              <p class="comparison-legend">{{ line }}</p>
            }
            <ul class="sr-only" [attr.aria-label]="copy.values">
              @for (v of values(); track v.start) {
                <li>{{ v.text }}</li>
              }
            </ul>
          }
        }
      }
    </app-collapsible-area>
  `,
  styles: `
    .comparison-sentence {
      margin: 0 0 16px;
      font-weight: var(--wf-weight-medium);
    }

    .comparison-legend {
      margin: 8px 0 0;
      color: var(--wf-text-muted);
      font-size: var(--wf-font-size-sm);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComparisonArea {
  protected readonly store = inject(PeriodStore);
  protected readonly device = inject(Device);
  private readonly colors = inject(ChartColorsService).colors;
  protected readonly copy = COPY.period.comparison;
  protected readonly loadFailed = COPY.period.loadFailed;
  protected readonly retry = COPY.common.retry;

  private readonly comparison = computed(() => this.store.summary()?.comparison ?? null);
  /** With no earlier period there is nothing to draw: the sentence says so. */
  protected readonly hasChart = computed(() => (this.comparison()?.periodsUsed ?? 0) > 0);

  protected readonly sentence = computed(() => {
    const c = this.comparison();
    if (!c) return '';
    if (c.periodsUsed === 0) return this.copy.noEarlier;
    const percent = comparisonPercent(c.current, c.average);
    if (percent === null) return this.copy.noEarlierSpend(c.periodsUsed);
    return this.copy.sentence(percent, c.periodsUsed, c.partial);
  });

  protected readonly data = computed(() => {
    const bars = this.comparison()?.bars ?? [];
    return comparisonBarData(
      this.colors(),
      bars.map((b, i) => ({
        label: periodShortLabel(b.start, b.end),
        value: b.total,
        current: i === bars.length - 1,
        partial: b.partial,
        sameDays: b.sameDays,
      })),
    );
  });

  protected readonly options = computed(() => {
    const bars = this.comparison()?.bars ?? [];
    return comparisonBarOptions(this.colors(), {
      valueLabels: !this.device.phone(),
      tooltipTitle: (i) => (bars[i] ? periodLabel(bars[i].start, bars[i].end) : ''),
      tooltipLines: (i) => {
        const b = bars[i];
        if (!b) return [];
        const lines = [formatIls(b.total)];
        if (b.sameDays != null) lines.push(this.sameDaysText(b.sameDays));
        return lines;
      },
    });
  });

  /** Under the chart while earlier bars are split: what their dark part is. */
  protected readonly legend = computed(() => {
    const c = this.comparison();
    return c?.bars.some((b) => b.sameDays != null) ? this.copy.sameDaysLegend(c.days) : null;
  });

  /** Value labels above the bars, from 768 only. */
  protected readonly plugins = computed(() =>
    this.device.phone() ? [] : [barValueLabels(this.colors(), (v) => wholeIls.format(v))],
  );

  /** "8 הימים הראשונים: ₪1,950.00", an earlier bar's same-day part. */
  private sameDaysText(amount: number): string {
    return `${this.copy.firstDays(this.comparison()?.days ?? 0)}: ${formatIls(amount)}`;
  }

  /** The text alternative: every period and its value. */
  protected readonly values = computed(() => {
    const c = this.comparison();
    const bars = c?.bars ?? [];
    return bars.map((b) => {
      let note = '';
      if (b.partial) note = ` (${this.copy.soFar})`;
      else if (b.sameDays != null) note = ` (${this.sameDaysText(b.sameDays)})`;
      return {
        start: b.start,
        text: `${periodLabel(b.start, b.end)}: ${formatIls(b.total)}${note}`,
      };
    });
  });
}
