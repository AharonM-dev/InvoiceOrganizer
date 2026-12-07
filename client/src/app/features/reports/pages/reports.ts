import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DatePickerModule } from 'primeng/datepicker';

import { ExportService } from '../../../shared/services/export.service';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';
import { cssVar, cssVarWithAlpha } from '../../../core/theme/theme-tokens';

import { InvoiceListDto, CategorySummaryDto } from '../../invoices/models/invoice.model';
import { InvoiceAnalytics } from '../../../shared/services/invoiceAnalytics.service';
import { ReportTrendBuilder } from '../data-access/report-trend';
import {
  formatDateLocal,
  getTrendWindow,
  ReportRange,
  getMonthsCount,
} from '../../../shared/utils/invoiceAnalyticsDate';
import { calculateReportKpis } from '../data-access/report-kpis';
import { TrendChartComponent } from '../../../shared/components/trend-chart/trend-chart';
import { CategoryChartComponent } from '../../../shared/components/category-chart/category-chart';

@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    DatePickerModule,
    TopBarComponent,
    TrendChartComponent,
    CategoryChartComponent,
  ],
  templateUrl: './reports.html',
  styleUrls: ['./reports.css'],
})
export class Reports implements OnInit {
  private InvoiceAnalytics = inject(InvoiceAnalytics);
  private trendBuilder = new ReportTrendBuilder();
  private exportService = inject(ExportService);

  dateRange?: Date[];
  range: ReportRange = 'monthly';
  setRange(range: ReportRange) {
    this.range = range;
    this.loadTrendChart();
  }

  monthlyTrendData: any;
  monthlyTrendOptions: any;

  categoryData: any;
  categoryOptions: any;

  topVendorsData: any;

  totalSpend = 0;
  monthlyAverage = 0;
  topCategory = '-';
  savings = 0;
  monthlyBudget = 0;

  state: 'loading' | 'error' | 'empty' | 'ready' = 'loading';

  /* Derived top-5 vendors list for the bar-list legend below the chart. */
  get topVendorsList(): Array<{ name: string; value: number; pct: number }> {
    const labels = this.topVendorsData?.labels ?? [];
    const data = this.topVendorsData?.datasets?.[0]?.data ?? [];
    const max = data.length ? Math.max(...data) : 1;
    return labels.map((name: string, i: number) => ({
      name,
      value: data[i] ?? 0,
      pct: max > 0 ? Math.round((data[i] / max) * 100) : 0,
    }));
  }

  /* Derived donut legend rows for the side panel. */
  get categoryLegend(): Array<{ name: string; value: number; color: string }> {
    const labels = this.categoryData?.labels ?? [];
    const data = this.categoryData?.datasets?.[0]?.data ?? [];
    const colors = this.categoryData?.datasets?.[0]?.backgroundColor ?? [];
    const fallback = cssVar('--wf-border', '#26262c');
    return labels.map((name: string, i: number) => ({
      name,
      value: data[i] ?? 0,
      color: colors[i] ?? fallback,
    }));
  }

  /* Dynamic trend chart header — reflects the active grain and date window. */
  get trendTitle(): string {
    const grainLabel: Record<string, string> = {
      daily: 'יומי',
      weekly: 'שבועי',
      monthly: 'חודשי',
      yearly: 'שנתי',
    };
    if (this.dateRange?.[0] && this.dateRange?.[1]) {
      const fmt = (d: Date) =>
        d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' });
      return `מגמת הוצאות — ${fmt(this.dateRange[0])} עד ${fmt(this.dateRange[1])}`;
    }
    return `מגמת הוצאות — תצוגה ${grainLabel[this.range]}`;
  }

  get trendSubtitle(): string {
    const defaultWindows: Record<string, string> = {
      daily: '30 הימים האחרונים',
      weekly: '12 השבועות האחרונים',
      monthly: '6 החודשים האחרונים',
      yearly: '5 השנים האחרונות',
    };
    if (this.dateRange?.[0] && this.dateRange?.[1]) {
      return 'סך ההוצאות לפי טווח התאריכים שנבחר';
    }
    return `סך ההוצאות ב${defaultWindows[this.range]}`;
  }

  ngOnInit() {
    this.initCharts();
    this.fetchData();
    this.loadTrendChart();
  }

  /* Refetch everything when the date-range picker changes. PrimeNG range mode
     emits [start, null] after the first pick — act only when both ends are set. */
  onDateRangeChange() {
    const start = this.dateRange?.[0];
    const end = this.dateRange?.[1];
    if (start instanceof Date && end instanceof Date) {
      this.fetchData();
      this.loadTrendChart();
    }
  }

  /* Explicit clear — resets the filter and reloads all-time data. */
  clearDateRange() {
    this.dateRange = undefined;
    this.fetchData();
    this.loadTrendChart();
  }

  fetchData() {
    const dateQuery = this.buildDateRangeQuery();
    this.InvoiceAnalytics.getDashboardData(dateQuery).subscribe({
      next: (response) => {
        const invoices = response.invoices ?? [];
        const categories = response.categorySummary ?? [];

        this.monthlyBudget = response.profile?.budget ?? 0;

        this.applyKpis(invoices, categories);
        this.updateCategoryChart(categories);
        this.updateTopVendorsChart(invoices);

        this.state = response.hasAnyInvoices ? 'ready' : 'empty';
      },
      error: (err) => {
        console.error('Error loading reports data', err);
        this.state = 'error';
      },
    });
  }

  private applyKpis(invoices: any[], categories: any[]) {
    const monthsCount = getMonthsCount(this.dateRange);

    const kpis = calculateReportKpis(invoices, categories, this.monthlyBudget, monthsCount);

    this.totalSpend = kpis.totalSpend;
    this.monthlyAverage = kpis.monthlyAverage;
    this.topCategory = kpis.topCategory;
    this.savings = kpis.savings;
  }

  private buildDateRangeQuery() {
    if (this.dateRange?.[0] && this.dateRange?.[1]) {
      const from = formatDateLocal(this.dateRange[0]);
      const to = formatDateLocal(this.dateRange[1]);

      return {
        invoices: `?fromDate=${from}&toDate=${to}`,
        category: `?from=${from}&to=${to}`,
      };
    }
    return { invoices: '', category: '' };
  }

  loadTrendChart() {
    const trendWindow = getTrendWindow(this.range, this.dateRange);
    const from = formatDateLocal(trendWindow.from);
    const to = formatDateLocal(trendWindow.to);

    this.InvoiceAnalytics.getTrendData(this.range, from, to).subscribe({
      next: (rows) => {
        const trend = this.trendBuilder.build(rows ?? [], this.range, trendWindow);

        this.monthlyTrendData = {
          ...this.monthlyTrendData,
          labels: trend.labels,
          datasets: [
            {
              ...this.monthlyTrendData.datasets[0],
              data: trend.datasets[0].data,
            },
          ],
        };
      },
      error: (err) => console.error('Error loading trend data', err),
    });
  }

  updateCategoryChart(categories: CategorySummaryDto[]) {
    let labels = [];
    let data = [];
    let bgColors = [];

    const palette = [
      cssVar('--wf-accent', '#c8a76d'),
      cssVar('--wf-text-secondary', '#b8b8bf'),
      cssVar('--wf-success', '#6fa890'),
      cssVar('--wf-warn', '#c89860'),
      cssVar('--wf-danger', '#c47878'),
      cssVar('--wf-text-muted', '#72727a'),
    ];
    if (!categories || categories.length === 0) {
      labels = ['אין הוצאות מקוטלגות'];
      data = [1];
      bgColors = [cssVar('--wf-border', '#26262c')]; // border tone, themed
    } else {
      labels = categories.map((c) => c.categoryName || 'אחר');
      data = categories.map((c) => c.total || 0);
      bgColors = labels.map((_, i) => palette[i % palette.length]);
    }

    this.categoryData = {
      ...this.categoryData,
      labels: labels,
      datasets: [
        {
          ...this.categoryData.datasets[0],
          data: data,
          backgroundColor: bgColors,
        },
      ],
    };
  }

  updateTopVendorsChart(invoices: InvoiceListDto[]) {
    // קיבוץ לפי ספק.
    // InvoiceListDto exposes supplierName (the real field). The previous
    // implementation read inv.vendorName / inv.supplier?.name which do not
    // exist on the list contract — every invoice fell into 'Unknown'.
    const vendorMap = new Map<string, number>();

    invoices.forEach((inv) => {
      const vendorName = inv.supplierName || 'ללא ספק';
      const current = vendorMap.get(vendorName) || 0;
      vendorMap.set(vendorName, current + (inv.total || 0));
    });

    // המרה למערך ומיון
    const sortedVendors = Array.from(vendorMap.entries())
      .sort((a, b) => b[1] - a[1]) // יורד
      .slice(0, 5); // רק 5 הראשונים

    const labels = sortedVendors.map((v) => v[0]);
    const data = sortedVendors.map((v) => v[1]);

    this.topVendorsData = {
      ...this.topVendorsData,
      labels: labels,
      datasets: [
        {
          ...this.topVendorsData.datasets[0],
          data: data,
        },
      ],
    };
  }

  initCharts() {
    // Read live theme tokens — values come from CSS variables on
    // document.documentElement, so charts respect dark or light theme.
    const accent = cssVar('--wf-accent', '#c8a76d');
    const accentDim = cssVarWithAlpha('--wf-accent', 0.18, '#c8a76d');
    const accentClear = cssVarWithAlpha('--wf-accent', 0, '#c8a76d');
    const text = cssVar('--wf-text', '#ececef');
    const textMuted = cssVar('--wf-text-muted', '#72727a');
    const textSec = cssVar('--wf-text-secondary', '#b8b8bf');
    const border = cssVarWithAlpha('--wf-border', 0.6, '#26262c');
    const borderSolid = cssVar('--wf-border', '#26262c');
    const surface = cssVar('--wf-surface', '#131316');
    const donutPalette = [
      cssVar('--wf-accent', '#c8a76d'),
      cssVar('--wf-text-secondary', '#b8b8bf'),
      cssVar('--wf-success', '#6fa890'),
      cssVar('--wf-warn', '#c89860'),
      cssVar('--wf-danger', '#c47878'),
      cssVar('--wf-text-muted', '#72727a'),
    ];

    // 1. Monthly Trends (Line Chart) — seeded empty; real data fills it in fetchData()
    this.monthlyTrendData = {
      labels: [],
      datasets: [
        {
          label: 'הוצאות',
          data: [],
          fill: true,
          borderColor: accent,
          tension: 0.4,
          backgroundColor: (context: any) => {
            const ctx = context.chart.ctx;
            const gradient = ctx.createLinearGradient(0, 0, 0, 400);
            gradient.addColorStop(0, accentDim);
            gradient.addColorStop(1, accentClear);
            return gradient;
          },
          borderWidth: 2,
          pointBackgroundColor: accent,
          pointBorderColor: surface,
          pointBorderWidth: 2,
          pointRadius: 3,
          pointHoverRadius: 6,
        },
      ],
    };

    this.monthlyTrendOptions = {
      maintainAspectRatio: false,
      aspectRatio: 0.6,
      plugins: {
        legend: { display: false },
        tooltip: {
          mode: 'index',
          intersect: false,
          backgroundColor: surface,
          titleColor: text,
          bodyColor: textSec,
          borderColor: borderSolid,
          borderWidth: 1,
          padding: 10,
          displayColors: false,
        },
      },
      scales: {
        x: {
          ticks: { color: textMuted, font: { size: 11 } },
          grid: { color: border, drawBorder: false, tickLength: 0 },
        },
        y: {
          ticks: {
            color: textMuted,
            callback: function (value: any) {
              return '₪' + value;
            },
            font: { size: 11 },
          },
          grid: { color: border, drawBorder: false, borderDash: [5, 5] },
        },
      },
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
    };

    // 2. Category Distribution (Doughnut Chart) — seeded empty; real data fills it in fetchData()
    this.categoryData = {
      labels: [],
      datasets: [
        {
          data: [],
          backgroundColor: donutPalette.slice(0, 5),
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

    this.topVendorsData = {
      labels: [],
      datasets: [
        {
          data: [],
        },
      ],
    };
  }

  exportToExcel() {
    if (!this.categoryData || !this.categoryData.labels) {
      alert('אין נתונים לייצוא');
      return;
    }

    const categoryRows = this.categoryData.labels.map((label: string, index: number) => ({
      category: label,
      total: this.categoryData.datasets[0].data[index],
    }));

    const vendorRows = (this.topVendorsData?.labels ?? []).map((label: string, index: number) => ({
      vendor: label,
      total: this.topVendorsData.datasets[0].data[index],
    }));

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
