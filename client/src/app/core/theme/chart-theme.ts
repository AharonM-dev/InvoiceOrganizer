import { Injectable, computed, inject } from '@angular/core';
// Types only: the runtime import of chart.js lives in shared/ui/chart (app-chart) alone.
import type { ChartData, ChartDataset, ChartOptions, ScriptableContext } from 'chart.js';
import { ThemeService } from './theme.service';
import { cssVar, withAlpha } from './theme-tokens';

/*
 * The single source of chart styling: palette, dataset styles and options, all derived from the
 * --wf-* design tokens. Chart.js needs real color strings, so the tokens are resolved from <html>.
 * There are no hex fallbacks: styles.css defines every token for both themes and is loaded
 * before the app starts (and in the unit-test bundle).
 */

/** The --wf-* tokens the charts use, resolved for one theme. */
export interface ChartColors {
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  success: string;
  warn: string;
  danger: string;
  border: string;
  surface: string;
}

/** Resolves the chart tokens for the theme currently applied to <html>. */
export function readChartColors(): ChartColors {
  return {
    text: cssVar('--wf-text'),
    textSecondary: cssVar('--wf-text-secondary'),
    textMuted: cssVar('--wf-text-muted'),
    accent: cssVar('--wf-accent'),
    success: cssVar('--wf-success'),
    warn: cssVar('--wf-warn'),
    danger: cssVar('--wf-danger'),
    border: cssVar('--wf-border'),
    surface: cssVar('--wf-surface'),
  };
}

/** Per-category colors, in order; categories past the end wrap around. */
export function categoryPalette(c: ChartColors): readonly string[] {
  return [c.accent, c.textSecondary, c.success, c.warn, c.danger, c.textMuted];
}

/** The palette color of the category at `index`. */
export function categoryColor(c: ChartColors, index: number): string {
  const palette = categoryPalette(c);
  return palette[index % palette.length];
}

/* ---- Category doughnut ---- */

export interface CategorySlice {
  name: string;
  value: number;
  color: string;
}

/** Doughnut data for the category breakdown; each slice keeps the color its legend row shows. */
export function categoryDoughnutData(
  c: ChartColors,
  slices: CategorySlice[],
): ChartData<'doughnut'> {
  return {
    labels: slices.map((s) => s.name),
    datasets: [
      {
        data: slices.map((s) => s.value),
        backgroundColor: slices.map((s) => s.color),
        borderColor: c.surface,
        borderWidth: 2,
        hoverOffset: 8,
      },
    ],
  };
}

/** The legend is rendered as HTML next to the chart, so Chart.js draws none. */
export function categoryDoughnutOptions(): ChartOptions<'doughnut'> {
  return {
    maintainAspectRatio: false,
    cutout: '70%',
    plugins: { legend: { display: false } },
  };
}

/* ---- Spend trend (line) ---- */

/** Line-chart data and dataset types, so pages build data without importing chart.js. */
export type LineChartData = ChartData<'line'>;
export type LineDataset = ChartDataset<'line'>;
type LineStyle = Omit<LineDataset, 'data'>;

/** Axis tick labels: muted, 11px. A fresh object per axis. */
function axisTicks(c: ChartColors) {
  return { color: c.textMuted, font: { size: 11 } };
}

/** Filled accent line without points (dashboard overview). */
export function spendAreaStyle(c: ChartColors): LineStyle {
  return {
    fill: true,
    borderColor: c.accent,
    backgroundColor: withAlpha(c.accent, 0.12),
    tension: 0.4,
    pointRadius: 0,
    borderWidth: 2,
  };
}

/** Dashed muted line for the monthly budget (dashboard overview). */
export function budgetLineStyle(c: ChartColors): LineStyle {
  return {
    fill: false,
    borderColor: c.textMuted,
    borderDash: [5, 5],
    pointRadius: 0,
    borderWidth: 1.2,
  };
}

/** Accent line with points over a fading accent gradient (reports). */
export function spendGradientStyle(c: ChartColors): LineStyle {
  const accentDim = withAlpha(c.accent, 0.18);
  const accentClear = withAlpha(c.accent, 0);
  return {
    fill: true,
    borderColor: c.accent,
    tension: 0.4,
    backgroundColor: (context: ScriptableContext<'line'>) => {
      const gradient = context.chart.ctx.createLinearGradient(0, 0, 0, 400);
      gradient.addColorStop(0, accentDim);
      gradient.addColorStop(1, accentClear);
      return gradient;
    },
    borderWidth: 2,
    pointBackgroundColor: c.accent,
    pointBorderColor: c.surface,
    pointBorderWidth: 2,
    pointRadius: 3,
    pointHoverRadius: 6,
  };
}

/** Compact trend (dashboard): legend top-end, no vertical grid lines. */
export function overviewTrendOptions(c: ChartColors): ChartOptions<'line'> {
  return {
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: { usePointStyle: true, color: c.textSecondary, font: { size: 11 } },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: axisTicks(c) },
      y: { grid: { color: withAlpha(c.border, 0.6) }, ticks: axisTicks(c) },
    },
  };
}

/** Detailed trend (reports): no legend, themed index tooltip, shekel y ticks. */
export function detailedTrendOptions(c: ChartColors): ChartOptions<'line'> {
  const gridColor = withAlpha(c.border, 0.6);
  return {
    maintainAspectRatio: false,
    aspectRatio: 0.6,
    plugins: {
      legend: { display: false },
      tooltip: {
        mode: 'index',
        intersect: false,
        backgroundColor: c.surface,
        titleColor: c.text,
        bodyColor: c.textSecondary,
        borderColor: c.border,
        borderWidth: 1,
        padding: 10,
        displayColors: false,
      },
    },
    scales: {
      x: {
        ticks: axisTicks(c),
        grid: { color: gridColor, tickLength: 0 },
      },
      y: {
        ticks: { ...axisTicks(c), callback: (value) => '₪' + value },
        grid: { color: gridColor },
      },
    },
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
  };
}

/**
 * Chart colors for the active theme, recomputed when ThemeService switches themes.
 *
 * Pages read `colors()` once, when they open, so a chart on screen keeps the colors it was drawn
 * with until the page is opened again (the theme is only switchable from Settings today).
 */
@Injectable({ providedIn: 'root' })
export class ChartThemeService {
  private readonly theme = inject(ThemeService).theme;

  readonly colors = computed(() => {
    // Dependency only: ThemeService has already written data-theme when the signal changes.
    this.theme();
    return readChartColors();
  });
}
