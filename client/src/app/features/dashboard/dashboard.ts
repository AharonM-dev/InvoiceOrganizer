import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { AvatarModule } from 'primeng/avatar';
import { TopBarComponent } from '../../layout/top-bar/top-bar';
import { cssVar, cssVarWithAlpha } from '../../core/theme/theme-tokens';
import { ExportService } from '../../shared/services/export.service';
import { InvoiceAnalytics } from '../../shared/services/invoiceAnalytics.service';
import {
  formatDateLocal,
  formatMonthLabel,
  parseDateOnlyLocal,
  toWholeShekels,
} from '../../shared/utils/invoiceAnalyticsDate';
import { TrendChartComponent } from '../../shared/components/trend-chart/trend-chart';
import { CategoryChartComponent } from '../../shared/components/category-chart/category-chart';
import { ReportTrendBuilder } from '../reports/data-access/report-trend';
import { CategorySummaryDto } from '../invoices/models/invoice.model';

type LoadState = 'loading' | 'error' | 'empty' | 'ready';

/** Share of the monthly budget spent: neutral < 80%, warn 80–100%, over > 100%. */
export type BudgetLevel = 'neutral' | 'warn' | 'over';

export interface BudgetUsage {
  /** Rounded percent of the budget spent, e.g. 143. */
  percent: number;
  level: BudgetLevel;
  /** Whole shekels over budget; 0 unless level is 'over'. */
  overBy: number;
}

/** Budget usage for one month. Returns null when no budget is set (budget <= 0). */
export function calculateBudgetUsage(spent: number, monthlyBudget: number): BudgetUsage | null {
  if (!(monthlyBudget > 0)) return null;
  // Compare in whole shekels, like the UI shows them, so "חריגה של ₪0" can't happen.
  const spentShekels = toWholeShekels(spent);
  const budgetShekels = toWholeShekels(monthlyBudget);
  const overBy = Math.max(spentShekels - budgetShekels, 0);
  const ratio = spentShekels / budgetShekels;
  const level: BudgetLevel = overBy > 0 ? 'over' : ratio >= 0.8 ? 'warn' : 'neutral';
  return { percent: Math.round(ratio * 100), level, overBy };
}

/*
 * The app is zoneless: everything the template reads is a signal or a computed,
 * so values set inside HTTP callbacks re-render without any user interaction.
 */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    TableModule,
    AvatarModule,
    TopBarComponent,
    TrendChartComponent,
    CategoryChartComponent,
  ],
  templateUrl: './dashboard.html',
  styleUrls: ['./dashboard.css'],
})
export class DashboardComponent implements OnInit {
  private invoiceAnalytics = inject(InvoiceAnalytics);
  private exportService = inject(ExportService);
  private destroyRef = inject(DestroyRef);
  private trendBuilder = new ReportTrendBuilder();

  /* ---- State ---- */

  readonly state = signal<LoadState>('loading');
  /** Invoices of the current calendar month (the request is scoped to it), newest first. */
  readonly expenses = signal<Expense[]>([]);
  private readonly categorySummary = signal<CategorySummaryDto[]>([]);
  readonly monthlyBudget = signal(0);
  private readonly trend = signal<{ labels: string[]; data: number[] } | null>(null);

  /* ---- Chart config (theme tokens are read once, when the page opens) ---- */

  private readonly palette = [
    cssVar('--wf-accent', '#c8a76d'),
    cssVar('--wf-text-secondary', '#b8b8bf'),
    cssVar('--wf-success', '#6fa890'),
    cssVar('--wf-warn', '#c89860'),
    cssVar('--wf-danger', '#c47878'),
    cssVar('--wf-text-muted', '#72727a'),
  ];
  readonly expenseTrendOptions = buildTrendOptions();
  readonly categoryOptions = {
    maintainAspectRatio: false,
    cutout: '70%',
    plugins: { legend: { display: false } },
  };

  /* ---- Derived view state ---- */

  readonly currentMonthLabel = formatMonthLabel(new Date());

  readonly monthTotal = computed(() =>
    toWholeShekels(this.expenses().reduce((sum, e) => sum + (e.amount || 0), 0)),
  );
  readonly monthInvoiceCount = computed(() => this.expenses().length);
  readonly monthSupplierCount = computed(
    () => new Set(this.expenses().map((e) => (e.vendor || '').trim()).filter(Boolean)).size,
  );
  readonly monthHasActivity = computed(() => this.monthInvoiceCount() > 0);

  readonly budgetUsage = computed(() => calculateBudgetUsage(this.monthTotal(), this.monthlyBudget()));

  readonly recentExpenses = computed(() => this.expenses().slice(0, 5));

  readonly categoryEmpty = computed(() => this.categorySummary().length === 0);

  readonly topCategory = computed(() => {
    const rows = this.categorySummary();
    if (!rows.length) return null;
    const top = rows.reduce((a, b) => ((b.total ?? 0) > (a.total ?? 0) ? b : a), rows[0]);
    return { name: top.categoryName ?? 'אחר', total: Number(top.total) || 0 };
  });

  readonly categoryLegend = computed(() =>
    this.categorySummary().map((c, i) => ({
      name: c.categoryName ?? 'אחר',
      value: Number(c.total) || 0,
      color: this.palette[i % this.palette.length],
    })),
  );

  readonly categoryChart = computed(() => {
    const legend = this.categoryLegend();
    return {
      labels: legend.map((c) => c.name),
      datasets: [
        {
          data: legend.map((c) => c.value),
          backgroundColor: legend.map((c) => c.color),
          borderColor: cssVar('--wf-surface', '#131316'),
          borderWidth: 2,
          hoverOffset: 8,
        },
      ],
    };
  });

  /* "Not loaded yet" counts as active, so the no-activity note doesn't flash while loading. */
  readonly trendHasRecentActivity = computed(() => {
    const trend = this.trend();
    return trend === null || trend.data.some((v) => v > 0);
  });

  readonly expenseTrendChart = computed(() => {
    const { labels, data } = this.trend() ?? { labels: [], data: [] };
    const budget = this.monthlyBudget();
    const datasets: any[] = [
      {
        label: 'הוצאות בפועל',
        data,
        fill: true,
        borderColor: cssVar('--wf-accent', '#c8a76d'),
        backgroundColor: cssVarWithAlpha('--wf-accent', 0.12, '#c8a76d'),
        tension: 0.4,
        pointRadius: 0,
        borderWidth: 2,
      },
    ];
    // A budget line at ₪0 would look like a real target, so draw it only when a budget is set.
    if (budget > 0) {
      datasets.push({
        label: 'תקציב חודשי',
        data: labels.map(() => budget),
        fill: false,
        borderColor: cssVar('--wf-text-muted', '#72727a'),
        borderDash: [5, 5],
        pointRadius: 0,
        borderWidth: 1.2,
      });
    }
    return { labels, datasets };
  });

  ngOnInit() {
    this.loadDashboardData();
  }

  loadDashboardData() {
    this.state.set('loading');

    const now = new Date();
    this.invoiceAnalytics
      .getDashboardDataForMonth(now.getFullYear(), now.getMonth() + 1)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.expenses.set(
            (response.invoices ?? []).map((inv) => ({
              id: inv.id,
              vendor: inv.supplierName ?? '',
              date: inv.invoiceDate,
              amount: inv.total,
            })),
          );
          this.monthlyBudget.set(response.profile?.budget ?? 0);
          this.categorySummary.set(response.categorySummary ?? []);
          this.state.set(response.hasAnyInvoices ? 'ready' : 'empty');
          this.loadTrendChart();
        },
        error: (err) => {
          console.error('שגיאה בטעינת נתונים', err);
          this.state.set('error');
        },
      });
  }

  /* Last six calendar months, including the current one, up to today (inclusive). */
  private loadTrendChart() {
    const today = new Date();
    const window = { from: new Date(today.getFullYear(), today.getMonth() - 5, 1), to: today };

    this.invoiceAnalytics
      .getTrendData('monthly', formatDateLocal(window.from), formatDateLocal(window.to))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          const built = this.trendBuilder.build(rows ?? [], 'monthly', window);
          this.trend.set({ labels: built.labels, data: built.datasets[0].data });
        },
        error: (err) => {
          console.error('שגיאה בטעינת גרף מגמה', err);
          this.trend.set({ labels: [], data: [] });
        },
      });
  }

  exportToExcel() {
    const expenses = this.expenses();
    if (!expenses.length) {
      alert('אין נתונים לייצוא');
      return;
    }

    const rows = expenses.map((exp) => ({
      id: exp.id ?? '',
      vendor: exp.vendor ?? '',
      date: exp.date ? parseDateOnlyLocal(exp.date).toLocaleDateString('he-IL') : '',
      amount: exp.amount ?? 0,
    }));

    this.exportService.exportToExcel(
      [
        {
          name: 'הוצאות',
          columns: [
            { header: 'מזהה', key: 'id', width: 12 },
            { header: 'ספק', key: 'vendor', width: 25 },
            { header: 'תאריך', key: 'date', width: 15 },
            { header: 'סכום', key: 'amount', width: 15 },
          ],
          rows,
        },
      ],
      `Dashboard_Expenses_${new Date().getTime()}`,
    );
  }
}

function buildTrendOptions() {
  const textMuted = cssVar('--wf-text-muted', '#72727a');
  const textSec = cssVar('--wf-text-secondary', '#b8b8bf');
  const gridColor = cssVarWithAlpha('--wf-border', 0.6, '#26262c');
  return {
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: { usePointStyle: true, color: textSec, font: { size: 11 } },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: textMuted, font: { size: 11 } } },
      y: { grid: { color: gridColor }, ticks: { color: textMuted, font: { size: 11 } } },
    },
  };
}

export interface Expense {
  id: number;
  vendor: string;
  date: string;
  amount: number;
}
