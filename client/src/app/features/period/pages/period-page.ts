import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { COPY } from '../../../core/copy/he';
import { ComparisonArea } from '../components/comparison-area';
import { MoneyArea } from '../components/money-area';
import { PeriodArea } from '../components/period-area';
import { PeriodPicker } from '../components/period-picker';
import { WaitingArea } from '../components/waiting-area';
import { isYmd } from '../data-access/period-format';
import { PeriodStore } from '../data-access/period.store';

/**
 * The signed-in home, "the period" (spec §4.1; R4.1–R4.3): the period picker, then four areas
 * that load and fail on their own:
 * 1. מחכה לך: what waits, of every period (ShellState's list);
 * 2. התקופה: the total and the state line with its action;
 * 3. בהשוואה לתקופות קודמות: the one chart;
 * 4. לאן הלך הכסף: categories and suppliers.
 *
 * The period on screen is in the URL, `?period=2026-10-01`, so coming back home keeps it; an
 * unknown or malformed value shows the current period. Layout by width (spec §4.1): a phone
 * stacks 1 and 2 and folds 3 and 4 into rows; a tablet stacks all four; a desktop sets 1 and 2
 * side by side (about 3:2) and 3 and 4 below them (about 2:3).
 */
@Component({
  selector: 'app-period-page',
  imports: [PeriodPicker, WaitingArea, PeriodArea, ComparisonArea, MoneyArea],
  providers: [PeriodStore],
  templateUrl: './period-page.html',
  styleUrl: './period-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeriodPage {
  protected readonly store = inject(PeriodStore);
  private readonly router = inject(Router);
  protected readonly copy = COPY.period;

  private readonly requested = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map((params) => {
        const value = params.get('period');
        return isYmd(value) ? value : null;
      }),
    ),
    { initialValue: null },
  );

  constructor() {
    effect(() => this.store.requested.set(this.requested()));
  }

  /** The current period drops the parameter; another one puts its start in the URL. */
  protected show(start: string | null): void {
    const current = this.store.current()?.start;
    void this.router.navigate([], {
      queryParams: { period: start && start !== current ? start : null },
      queryParamsHandling: 'merge',
    });
  }
}
