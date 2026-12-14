import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DatePickerModule } from 'primeng/datepicker';

import { ExportService } from '../../../shared/services/export.service';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';
import {
  ChartColorsService,
  LineChartData,
  categoryColor,
  categoryDoughnutData,
  categoryDoughnutOptions,
  detailedTrendOptions,
  spendGradientStyle,
} from '../../../core/theme/chart-theme';

import {
  InvoiceListDto,
  CategorySummaryDto,
} from '../../../shared/data-access/invoices/invoice.model';
import { InvoiceAnalytics } from '../../../shared/analytics/invoiceAnalytics.service';
import { ReportTrendBuilder } from '../../../shared/analytics/report-trend';
import {
  formatDateLocal,
  formatMonthLabel,
  getTrendWindow,
  ReportRange,
} from '../../../shared/analytics/invoiceAnalyticsDate';
import { calculateReportKpis, DateRangeFilter } from '../data-access/report-kpis';
import { ChartComponent } from '../../../shared/ui/chart/chart';
import { KpiCard } from '../../../shared/ui/kpi-card/kpi-card';
import { PageState } from '../../../shared/ui/page-state/page-state';

type LoadState = 'loading' | 'error' | 'empty' | 'ready';

/*
 * The app is zoneless: everything the template reads is a signal or a computed,
 * so values set inside HTTP callbacks re-render without any user interaction.
 */
@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    DatePickerModule,
    TopBarComponent,
    ChartComponent,
    KpiCard,
    PageState,
  ],
  templateUrl: './reports.html',
  styleUrls: ['./reports.css'],
})
export class Reports implements OnInit {
  private invoiceAnalytics = inject(InvoiceAnalytics);
  private exportService = inject(ExportService);
  private destroyRef = inject(DestroyRef);
  private trendBuilder = new ReportTrendBuilder();

  // Bumped on every data load, so a slow response for an old filter can't overwrite a newer one.
  private dataRequestSeq = 0;
  private trendRequestSeq = 0;

  /* ---- State ---- */

  readonly state = signal<LoadState>('loading');
  readonly range = signal<ReportRange>('monthly');
  /** The range picker's options, in display order. */
  readonly rangeOptions: readonly { value: ReportRange; label: string }[] = [
    { value: 'daily', label: 'יומי' },
    { value: 'weekly', label: 'שבועי' },
    { value: 'monthly', label: 'חודשי' },
    { value: 'yearly', label: 'שנתי' },
  ];

  /** Raw picker value; PrimeNG range mode emits [start, null] after the first click. */
  readonly dateRange = signal<Date[] | undefined>(undefined);
  /** The filter the loaded data belongs to (set only when both ends are picked). */
  readonly appliedRange = signal<DateRangeFilter | null>(null);

  private readonly invoices = signal<InvoiceListDto[]>([]);
  private readonly categories = signal<CategorySummaryDto[]>([]);
  readonly monthlyBudget = signal(0);
  private readonly trend = signal<{ labels: string[]; data: number[] }>({ labels: [], data: [] });

  /* ---- Chart config (colours from the --wf-* tokens; app-chart updates the chart in place) ---- */

  private readonly chartColors = inject(ChartColorsService).colors;
  private readonly trendDatasetStyle = computed(() => spendGradientStyle(this.chartColors()));
  readonly monthlyTrendOptions = computed(() => detailedTrendOptions(this.chartColors()));
  readonly categoryOptions = categoryDoughnutOptions();

  /* ---- Derived view state ---- */

  readonly kpis = computed(() =>
    calculateReportKpis(
      this.invoices(),
      this.categories(),
      this.monthlyBudget(),
      this.appliedRange(),
      new Date(),
    ),
  );

  readonly hasInvoicesInView = computed(() => this.invoices().length > 0);

  readonly periodLabel = computed(() => (this.appliedRange() ? 'בטווח שנבחר' : 'כל התקופה'));

  readonly averageCaption = computed(() => {
    const months = this.kpis().averageMonths;
    if (months === 0) return 'אין חשבוניות לחישוב';
    const count = months === 1 ? 'חודש אחד' : `${months} חודשים`;
    return this.appliedRange()
      ? `על פני ${count} בטווח`
      : `על פני ${count}, מהחשבונית הראשונה עד האחרונה`;
  });

  readonly budgetTitle = computed(() => {
    const budget = this.kpis().budget;
    if (budget?.scope === 'range') {
      const months = budget.months === 1 ? 'חודש אחד' : `${budget.months} חודשים`;
      return `יתרת תקציב · ${months} בטווח`;
    }
    return `יתרת תקציב · ${formatMonthLabel(new Date())}`;
  });

  readonly monthlyTrendData = computed(() => {
    const { labels, data } = this.trend();
    const chart: LineChartData = {
      labels,
      datasets: [{ label: 'הוצאות', ...this.trendDatasetStyle(), data }],
    };
    return chart;
  });

  readonly categoryData = computed(() =>
    categoryDoughnutData(this.chartColors(), this.categoryLegend()),
  );

  /** Donut legend rows; empty when nothing is categorized (no placeholder slice). */
  readonly categoryLegend = computed(() =>
    this.categories().map((c, i) => ({
      name: c.categoryName || 'אחר',
      value: Number(c.total) || 0,
      color: categoryColor(this.chartColors(), i),
    })),
  );

  /** Top 5 suppliers by spend in the current view, with bar widths relative to the first. */
  readonly topVendorsList = computed(() => {
    const totals = new Map<string, number>();
    for (const inv of this.invoices()) {
      const name = inv.supplierName || 'ללא ספק';
      totals.set(name, (totals.get(name) ?? 0) + (Number(inv.itemsTotal) || 0));
    }
    const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const max = top.length ? top[0][1] : 0;
    return top.map(([name, value]) => ({
      name,
      value,
      pct: max > 0 ? Math.round((value / max) * 100) : 0,
    }));
  });

  /* Trend chart header: reflects the active grain and date window. */
  readonly trendTitle = computed(() => {
    const grainLabel: Record<ReportRange, string> = {
      daily: 'יומי',
      weekly: 'שבועי',
      monthly: 'חודשי',
      yearly: 'שנתי',
    };
    const applied = this.appliedRange();
    if (applied) {
      const fmt = (d: Date) =>
        d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' });
      return `מגמת הוצאות — ${fmt(applied.from)} עד ${fmt(applied.to)}`;
    }
    return `מגמת הוצאות — תצוגה ${grainLabel[this.range()]}`;
  });

  readonly trendSubtitle = computed(() => {
    const defaultWindows: Record<ReportRange, string> = {
      daily: '30 הימים האחרונים',
      weekly: '12 השבועות האחרונים',
      monthly: '6 החודשים האחרונים',
      yearly: '5 השנים האחרונות',
    };
    if (this.appliedRange()) return 'סך ההוצאות לפי טווח התאריכים שנבחר';
    return `סך ההוצאות ב${defaultWindows[this.range()]}`;
  });

  ngOnInit() {
    this.fetchData();
    this.loadTrendChart();
  }

  setRange(range: ReportRange) {
    this.range.set(range);
    this.loadTrendChart();
  }

  /* Refetch when the picker has both ends; ignore the intermediate [start, null] value. */
  onDateRangeChange(value: Date[] | null | undefined) {
    this.dateRange.set(value ?? undefined);
    const start = value?.[0];
    const end = value?.[1];
    if (start instanceof Date && end instanceof Date) {
      this.appliedRange.set({ from: start, to: end });
      this.fetchData();
      this.loadTrendChart();
    } else if (!start && this.appliedRange()) {
      // The picker's own "Clear" button emits null.
      this.clearDateRange();
    }
  }

  /* Explicit clear: reset the filter and reload all-time data. */
  clearDateRange() {
    this.dateRange.set(undefined);
    this.appliedRange.set(null);
    this.fetchData();
    this.loadTrendChart();
  }

  fetchData() {
    const seq = ++this.dataRequestSeq;
    // Only the first load (and a retry after an error) replaces the page with a spinner;
    // a filter change keeps the current numbers on screen until the new ones arrive.
    if (this.state() !== 'ready') this.state.set('loading');

    this.invoiceAnalytics
      .getDashboardData(this.buildDateRangeQuery())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (seq !== this.dataRequestSeq) return;
          this.invoices.set(response.invoices ?? []);
          this.categories.set(response.categorySummary ?? []);
          this.monthlyBudget.set(response.profile?.budget ?? 0);
          this.state.set(response.hasAnyInvoices ? 'ready' : 'empty');
        },
        error: (err) => {
          if (seq !== this.dataRequestSeq) return;
          console.error('Error loading reports data', err);
          this.state.set('error');
        },
      });
  }

  private buildDateRangeQuery() {
    const applied = this.appliedRange();
    if (!applied) return { invoices: '', category: '' };
    const from = formatDateLocal(applied.from);
    const to = formatDateLocal(applied.to);
    return {
      invoices: `?fromDate=${from}&toDate=${to}`,
      category: `?from=${from}&to=${to}`,
    };
  }

  loadTrendChart() {
    const seq = ++this.trendRequestSeq;
    const range = this.range();
    const applied = this.appliedRange();
    const trendWindow = getTrendWindow(range, applied ? [applied.from, applied.to] : undefined);

    this.invoiceAnalytics
      .getTrendData(range, formatDateLocal(trendWindow.from), formatDateLocal(trendWindow.to))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          if (seq !== this.trendRequestSeq) return;
          const built = this.trendBuilder.build(rows ?? [], range, trendWindow);
          this.trend.set({ labels: built.labels, data: built.datasets[0].data });
        },
        error: (err) => console.error('Error loading trend data', err),
      });
  }

  exportToExcel() {
    const categoryRows = this.categoryLegend().map((c) => ({ category: c.name, total: c.value }));
    const vendorRows = this.topVendorsList().map((v) => ({ vendor: v.name, total: v.value }));

    if (!categoryRows.length && !vendorRows.length) {
      alert('אין נתונים לייצוא');
      return;
    }

    this.exportService.exportToExcel(
      [
        {
          name: 'סיכום קטגוריות',
          columns: [
            { header: 'קטגוריה', key: 'category', width: 25 },
            { header: 'סכום כולל', key: 'total', width: 18 },
          ],
          rows: categoryRows,
        },
        {
          name: 'הספקים המובילים',
          columns: [
            { header: 'ספק', key: 'vendor', width: 25 },
            { header: 'הוצאה כוללת', key: 'total', width: 18 },
          ],
          rows: vendorRows,
        },
      ],
      `Reports_Summary_${new Date().getTime()}`,
    );
  }
}
