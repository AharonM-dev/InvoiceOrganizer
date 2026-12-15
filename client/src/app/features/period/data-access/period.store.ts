import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Subject, catchError, firstValueFrom, map, merge, of, switchMap, tap } from 'rxjs';
import { COPY } from '../../../core/copy/he';
import { ShellState } from '../../../layout/shell/shell-state';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { PeriodFile } from './period-export';
import { periodLabel, toYmd } from './period-format';
import type { PeriodDto, PeriodSummaryDto } from './period.models';
import { PeriodService } from './period.service';

/** Where an area's data stands. */
export type AreaLoad = 'loading' | 'ready' | 'error';

/** How a period action ended, for the dialog that asked for it. */
export type ActionResult =
  | { ok: true }
  /** The server refused the date (400 on SentAt); the dialog stays open with this message. */
  | { ok: false; message: string }
  /** Anything else: a toast said so, or the period was read again (409); the dialog closes. */
  | { ok: false; message: null };

/**
 * Home's period data, shared by its areas (provided by the page):
 * - the periods (GET /api/periods, newest first: the first is the current one) and the one shown,
 *   from `?period=` when it names a period in the list, else the current one;
 * - the shown period's summary (areas 2–4), read again whenever the shown period changes;
 * - the period actions (export, mark sent, unmark), one request each at a time;
 * - after an upload, and when a document has been read, the list and the summary are read again
 *   in place (ShellState's documentsChanged$, which re-reads the waiting list too), so area 2 agrees with area 1.
 *
 * The list and the summary load and fail on their own; the waiting list is ShellState's.
 */
@Injectable()
export class PeriodStore {
  private readonly api = inject(PeriodService);
  private readonly toasts = inject(ToastService);
  private readonly file = inject(PeriodFile);

  /** `?period=` from the URL, unchecked. */
  readonly requested = signal<string | null>(null);

  readonly periods = signal<readonly PeriodDto[]>([]);
  readonly periodsLoad = signal<AreaLoad>('loading');
  readonly current = computed<PeriodDto | null>(() => this.periods()[0] ?? null);
  /** The period on screen: the requested one if it exists, else the current one. */
  readonly selected = computed<PeriodDto | null>(() => {
    const list = this.periods();
    return list.find((p) => p.start === this.requested()) ?? list[0] ?? null;
  });
  readonly isCurrent = computed(() => this.selected()?.start === this.current()?.start);
  readonly label = computed(() => {
    const p = this.selected();
    return p ? periodLabel(p.start, p.end) : '';
  });

  readonly summary = signal<PeriodSummaryDto | null>(null);
  private readonly summaryState = signal<AreaLoad>('loading');
  /** The summary fails with the list too: without the list there is no period to ask for. */
  readonly summaryLoad = computed<AreaLoad>(() =>
    this.periodsLoad() === 'error' ? 'error' : this.summaryState(),
  );
  /** The shown period's line: the summary's, replaced by each action's answer. */
  readonly period = computed(() => this.summary()?.period ?? null);

  /** Today, `yyyy-MM-dd`, local. */
  readonly today = toYmd(new Date());

  readonly exporting = signal(false);
  readonly marking = signal(false);

  private readonly summaryRetry$ = new Subject<void>();
  private readonly shownStart = computed(() => this.selected()?.start ?? null);

  constructor() {
    const destroyRef = inject(DestroyRef);
    merge(toObservable(this.shownStart), this.summaryRetry$.pipe(map(() => this.shownStart())))
      .pipe(
        switchMap((start) => {
          this.summary.set(null);
          this.summaryState.set('loading');
          if (!start) return of(undefined);
          return this.api.summary(start).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe((summary) => {
        if (summary === undefined) return;
        this.summary.set(summary);
        this.summaryState.set(summary ? 'ready' : 'error');
      });

    // A new or newly read document changes the pending count and estimate: read the period again,
    // keeping the figures on screen meanwhile. A failure here keeps what is shown.
    inject(ShellState)
      .documentsChanged$.pipe(
        tap(() => this.reloadPeriodsQuietly()),
        switchMap(() => {
          const start = this.shownStart();
          if (!start) return of(null);
          return this.api.summary(start).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe((summary) => {
        if (!summary || summary.period.start !== this.shownStart()) return;
        this.summary.set(summary);
        this.summaryState.set('ready');
      });
    this.loadPeriods();
  }

  loadPeriods(): void {
    this.periodsLoad.set('loading');
    this.api.list().subscribe({
      next: (list) => {
        this.periods.set(list);
        this.periodsLoad.set('ready');
      },
      error: () => this.periodsLoad.set('error'),
    });
  }

  /** The picker's list again, with no loading state; a failure keeps the list shown. */
  private reloadPeriodsQuietly(): void {
    this.api.list().subscribe({
      next: (list) => {
        this.periods.set(list);
        this.periodsLoad.set('ready');
      },
      error: () => undefined,
    });
  }

  /** "נסה שוב" of areas 2–4. */
  retrySummary(): void {
    if (this.periodsLoad() === 'error') this.loadPeriods();
    else this.summaryRetry$.next();
  }

  /**
   * Records the export and downloads the file. A second call while one runs does nothing, so a
   * double click sends one request. The line follows the server at once: if only the file fails,
   * the export is still recorded and "ייצוא שוב" downloads it again.
   */
  async export(): Promise<ActionResult> {
    const period = this.period();
    if (!period || this.exporting()) return { ok: false, message: null };
    this.exporting.set(true);
    try {
      const result = await firstValueFrom(this.api.export(period.start));
      this.applyPeriod(result.period);
      try {
        await this.file.download(
          result.rows,
          COPY.period.export.fileName(periodLabel(period.start, period.end)),
        );
      } catch {
        this.toasts.show({ text: COPY.period.export.fileFailed, tone: 'error' });
        return { ok: false, message: null };
      }
      return { ok: true };
    } catch (err) {
      return this.failed(err, COPY.period.export.failed);
    } finally {
      this.exporting.set(false);
    }
  }

  /** Marks the period sent on `sentAt` (`yyyy-MM-dd`); today goes as no date at all. */
  async markSent(sentAt: string): Promise<ActionResult> {
    const period = this.period();
    if (!period || this.marking()) return { ok: false, message: null };
    this.marking.set(true);
    try {
      const date = sentAt === this.today ? null : sentAt;
      this.applyPeriod(await firstValueFrom(this.api.markSent(period.start, date)));
      return { ok: true };
    } catch (err) {
      if (isFutureSentAt(err)) return { ok: false, message: COPY.period.markSent.future };
      return this.failed(err, COPY.period.markSent.failed);
    } finally {
      this.marking.set(false);
    }
  }

  async unmarkSent(): Promise<ActionResult> {
    const period = this.period();
    if (!period || this.marking()) return { ok: false, message: null };
    this.marking.set(true);
    try {
      this.applyPeriod(await firstValueFrom(this.api.unmarkSent(period.start)));
      return { ok: true };
    } catch (err) {
      return this.failed(err, COPY.period.unmark.failed);
    } finally {
      this.marking.set(false);
    }
  }

  /** A new state of the shown period: in its line and in the picker's list. */
  private applyPeriod(period: PeriodDto): void {
    this.summary.update((s) => (s && s.period.start === period.start ? { ...s, period } : s));
    this.periods.update((list) => list.map((p) => (p.start === period.start ? period : p)));
  }

  /**
   * A 409 means the period moved on meanwhile (another tab, a change): read the periods and the
   * summary again, so the line, the figures and the picker all show the real state. Any other
   * failure is a toast.
   */
  private failed(err: unknown, message: string): ActionResult {
    if (err instanceof HttpErrorResponse && err.status === 409) {
      this.summaryRetry$.next();
      this.reloadPeriodsQuietly();
      this.toasts.show({ text: COPY.period.stateChanged, tone: 'error' });
      return { ok: false, message: null };
    }
    const text =
      err instanceof HttpErrorResponse && err.status === 0 ? COPY.errors.network : message;
    this.toasts.show({ text, tone: 'error' });
    return { ok: false, message: null };
  }
}

/** The server's 400 for a sent date in the future: a validation problem on SentAt. */
function isFutureSentAt(err: unknown): boolean {
  if (!(err instanceof HttpErrorResponse) || err.status !== 400) return false;
  const errors = (err.error as { errors?: Record<string, unknown> } | null)?.errors;
  return !!errors && ('SentAt' in errors || 'sentAt' in errors);
}
