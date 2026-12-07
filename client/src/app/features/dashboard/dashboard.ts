import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { AvatarModule } from 'primeng/avatar';
import { TopBarComponent } from '../../layout/top-bar/top-bar';
import { cssVar, cssVarWithAlpha } from '../../core/theme/theme-tokens';
import { ExportService } from '../../shared/services/export.service';
import { InvoiceAnalytics } from '../../shared/services/invoiceAnalytics.service';
import { formatDateLocal, parseDateOnlyLocal } from '../../shared/utils/invoiceAnalyticsDate';
import { TrendChartComponent } from '../../shared/components/trend-chart/trend-chart';
import { CategoryChartComponent } from '../../shared/components/category-chart/category-chart';
import { ReportTrendBuilder } from '../reports/data-access/report-trend';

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
  state: 'loading' | 'error' | 'empty' | 'ready' = 'loading';

  expenses: Expense[] = [];
  expenseTrendChart: any;
  expenseTrendOptions: any;
  categoryChart: any;
  categoryOptions: any;

  topCategoryName: string | null = null;
  topCategoryTotal = 0;

  monthlyBudget = 0;

  trendHasRecentActivity = true;

  categoryEmpty = false;

  private InvoiceAnalytics = inject(InvoiceAnalytics);
  private cd = inject(ChangeDetectorRef);
  private exportService = inject(ExportService);
  private trendBuilder = new ReportTrendBuilder();

  private get currentMonthExpenses(): Expense[] {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    return this.expenses.filter((e) => {
      if (!e.date) return false;
      const d = parseDateOnlyLocal(e.date);
      return d.getFullYear() === y && d.getMonth() === m;
    });
  }
  get monthTotal(): number {
    return this.currentMonthExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  }
  get monthInvoiceCount(): number {
    return this.currentMonthExpenses.length;
  }
  get monthSupplierCount(): number {
    const seen = new Set<string>();
    for (const e of this.currentMonthExpenses) {
      const v = (e.vendor || '').trim();
      if (v) seen.add(v);
    }
    return seen.size;
  }
  get monthHasActivity(): boolean {
    return this.monthInvoiceCount > 0;
  }
  get currentMonthLabel(): string {
    return new Date().toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
  }

  ngOnInit() {
    this.loadDashboardData();
    this.initCharts();
  }

  loadDashboardData() {
    this.state = 'loading';

    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;

    this.InvoiceAnalytics.getDashboardDataForMonth(year, month).subscribe({
      next: (response) => {
        this.expenses = (response.invoices ?? []).map((inv) => ({
          id: inv.id,
          vendor: inv.supplierName ?? '',
          date: inv.invoiceDate,
          amount: inv.total,
        }));

        this.monthlyBudget = response.profile?.budget ?? 0;

        this.processCategoryData(response.categorySummary);
        this.loadTrendChart();

        this.state = response.hasAnyInvoices ? 'ready' : 'empty';
        this.cd.detectChanges();
      },
      error: (err) => {
        console.error('שגיאה בטעינת נתונים', err);
        this.state = 'error';
        this.cd.detectChanges();
      },
    });
  }

  /* Wireframe palette — one brand color plus tonal grays/state hues. The
     hex values are read from CSS variables at chart-init time so the
     chart adopts whatever the active theme set on document.documentElement. */
  private get chartPalette(): string[] {
    return [
      cssVar('--wf-accent', '#c8a76d'),
      cssVar('--wf-text-secondary', '#b8b8bf'),
      cssVar('--wf-success', '#6fa890'),
      cssVar('--wf-warn', '#c89860'),
      cssVar('--wf-danger', '#c47878'),
      cssVar('--wf-text-muted', '#72727a'),
    ];
  }

  processCategoryData(summaryData: any[]) {
    if (!summaryData || summaryData.length === 0) {
      // No categorized items — render an honest empty message in the donut
      // card instead of a fake placeholder slice.
      this.categoryEmpty = true;
      this.topCategoryName = null;
      this.topCategoryTotal = 0;
      return;
    }

    this.categoryEmpty = false;

    // CategorySummaryDto: { categoryId, categoryName, count, total }
    const labels = summaryData.map((x) => x.categoryName ?? 'אחר');
    const data = summaryData.map((x) => Number(x.total) || 0);
    const bgColors = labels.map((_, i) => this.chartPalette[i % this.chartPalette.length]);

    const top = summaryData.reduce(
      (a, b) => ((b.total ?? 0) > (a.total ?? 0) ? b : a),
      summaryData[0],
    );
    this.topCategoryName = top.categoryName ?? 'אחר';
    this.topCategoryTotal = Number(top.total) || 0;

    this.categoryChart = {
      labels: labels,
      datasets: [
        {
          data: data,
          backgroundColor: bgColors,
          borderColor: cssVar('--wf-surface', '#131316'),
          borderWidth: 2,
          hoverOffset: 8,
        },
      ],
    };
  }

  private loadTrendChart() {
  const today = new Date();

  const from = new Date(today.getFullYear(), today.getMonth() - 5, 1);

  const to = new Date(today);
  to.setDate(to.getDate() + 1);

  this.InvoiceAnalytics
    .getTrendData('monthly', formatDateLocal(from), formatDateLocal(to))
    .subscribe({
      next: (rows) => {
        const labels: string[] = [];
        const data: number[] = [];

        const map = new Map(rows.map((r) => [`${r.year}-${r.month}`, r.total || 0]));

        for (let d = new Date(from); d <= to; d.setMonth(d.getMonth() + 1)) {
          labels.push(d.toLocaleString('en-US', { month: 'short' }));
          data.push(map.get(`${d.getFullYear()}-${d.getMonth() + 1}`) || 0);
        }

        this.trendHasRecentActivity = data.some((v) => v > 0);

        if (this.expenseTrendChart) {
          const budgetData = labels.map(() => this.monthlyBudget);

          this.expenseTrendChart = {
            ...this.expenseTrendChart,
            labels,
            datasets: [
              { ...this.expenseTrendChart.datasets[0], data },
              { ...this.expenseTrendChart.datasets[1], data: budgetData },
            ],
          };
        }

        this.cd.detectChanges();
      },
      error: (err) => {
        console.error('שגיאה בטעינת גרף מגמה', err);
        this.trendHasRecentActivity = false;
        this.cd.detectChanges();
      },
    });
}

  initCharts() {
    // Read live tokens — themed automatically per active data-theme.
    const accent = cssVar('--wf-accent', '#c8a76d');
    const accentFill = cssVarWithAlpha('--wf-accent', 0.12, '#c8a76d');
    const textMuted = cssVar('--wf-text-muted', '#72727a');
    const textSec = cssVar('--wf-text-secondary', '#b8b8bf');
    const surface = cssVar('--wf-surface', '#131316');
    const gridColor = cssVarWithAlpha('--wf-border', 0.6, '#26262c');

    this.expenseTrendChart = {
      labels: [],
      datasets: [
        {
          label: 'הוצאות בפועל',
          data: [],
          fill: true,
          borderColor: accent,
          backgroundColor: accentFill,
          tension: 0.4,
          pointRadius: 0,
          borderWidth: 2,
        },
        {
          label: 'תקציב יעד',
          data: [],
          fill: false,
          borderColor: textMuted,
          borderDash: [5, 5],
          pointRadius: 0,
          borderWidth: 1.2,
        },
      ],
    };

    this.expenseTrendOptions = {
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

    this.categoryChart = {
      labels: [],
      datasets: [
        {
          data: [],
          backgroundColor: this.chartPalette,
          borderColor: surface,
          borderWidth: 2,
          hoverOffset: 8,
        },
      ],
    };

    this.categoryOptions = {
      maintainAspectRatio: false,
      cutout: '70%',
      plugins: {
        legend: { display: false },
      },
    };
  }

  exportToExcel() {
    if (!this.expenses || this.expenses.length === 0) {
      alert('אין נתונים לייצוא');
      return;
    }

    const rows = this.expenses.map((exp) => ({
      id: exp.id ?? '',
      vendor: exp.vendor ?? '',
      date: exp.date ? new Date(exp.date).toLocaleDateString('he-IL') : '',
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

export interface Expense {
  id: number;
  vendor: string;
  date: string;
  amount: number;
}
