import { Injectable, computed } from '@angular/core';
// Types only: the runtime import of chart.js lives in shared/ui/chart (app-chart) alone.
import type { Chart, ChartData, ChartDataset, ChartOptions, Plugin } from 'chart.js';
import { cssVar, withAlpha } from './theme-tokens';

/*
 * The single source of chart styling: palette, dataset styles and options, all derived from the
 * --wf-* design tokens. Chart.js needs real color strings, so the tokens are resolved from <html>.
 * There are no hex fallbacks: styles.css defines every token and is loaded before the app
 * starts (and in the unit-test bundle).
 */

/** The --wf-* tokens the charts use, resolved to color strings. */
export interface ChartColors {
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  borderControl: string;
  chartOther: string;
  chartBar: string;
  border: string;
  surface: string;
}

/** Resolves the chart tokens from <html>. */
export function readChartColors(): ChartColors {
  return {
    text: cssVar('--wf-text'),
    textSecondary: cssVar('--wf-text-secondary'),
    textMuted: cssVar('--wf-text-muted'),
    accent: cssVar('--wf-accent'),
    borderControl: cssVar('--wf-border-control'),
    chartOther: cssVar('--wf-chart-other'),
    chartBar: cssVar('--wf-chart-bar'),
    border: cssVar('--wf-border'),
    surface: cssVar('--wf-surface'),
  };
}

/**
 * Per-category colors, in order; categories past the end wrap around. Ink to light grey: the
 * status colours keep their meaning (amber and red only for a warning or a failed read, spec
 * §5.4), so a category never borrows them.
 */
export function categoryPalette(c: ChartColors): readonly string[] {
  return [c.accent, c.textMuted, c.borderControl, c.chartOther, c.chartBar];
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

/**
 * Chart.js animates on its own (canvas and JS, out of reach of the global reduced-motion CSS
 * rule in base.css), so the options turn it off when the user asks for reduced motion.
 * Read at call time, like the colours.
 */
export function prefersReducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function motion(): { animation?: false } {
  return prefersReducedMotion() ? { animation: false } : {};
}

/** The legend is rendered as HTML next to the chart, so Chart.js draws none. */
export function categoryDoughnutOptions(): ChartOptions<'doughnut'> {
  return {
    ...motion(),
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

/**
 * Chart text: the app's family (Chart.js otherwise draws in its own default) at the micro size
 * (spec §6: chart labels). Read at call time, like the colours. A fresh object per use.
 */
export function chartFont() {
  return { family: cssVar('--wf-sans'), size: parseFloat(cssVar('--wf-font-size-sm')) };
}

/** Axis tick labels: muted, micro. A fresh object per axis. */
function axisTicks(c: ChartColors) {
  return { color: c.textMuted, font: chartFont() };
}

/** Filled accent line without points. */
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

/** Compact trend: legend top-end, no vertical grid lines. */
export function overviewTrendOptions(c: ChartColors): ChartOptions<'line'> {
  return {
    ...motion(),
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: { usePointStyle: true, color: c.textSecondary, font: chartFont() },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: axisTicks(c) },
      y: { grid: { color: withAlpha(c.border, 0.6) }, ticks: axisTicks(c) },
    },
  };
}

/* ---- Comparison with earlier periods (bar) ---- */

/** One bar of the home's comparison chart (spec §4.1 area 3). */
export interface ComparisonBar {
  /** The axis label, e.g. "נוב". */
  label: string;
  value: number;
  /** The period on screen: ink; the earlier ones are light. */
  current: boolean;
  /** Hatched: the current period is still open, so its bar covers part of it. */
  partial: boolean;
  /**
   * An earlier bar while the current period is open: the part of `value` the sentence compares,
   * its first days (D-30 A2). Drawn dark, with the rest of the bar light on top. Null or left out:
   * the bar is one colour, as a closed period's are.
   */
  sameDays?: number | null;
}

/** Bar corners: 10 at the top, 4 at the base (spec §6, G3-02). */
const BAR_RADIUS = { topLeft: 10, topRight: 10, bottomLeft: 4, bottomRight: 4 };
/** The lower part of a split bar: square at the top, where the light part sits on it. */
const LOWER_RADIUS = { topLeft: 0, topRight: 0, bottomLeft: 4, bottomRight: 4 };
/** The upper part of a split bar: rounded at the top only. */
const UPPER_RADIUS = { topLeft: 10, topRight: 10, bottomLeft: 0, bottomRight: 0 };

/**
 * Diagonal ink stripes on the light bar colour, for the current bar while its period is open.
 * null where there is no canvas to draw it on; the bar is then plain ink.
 */
export function hatchPattern(c: ChartColors): CanvasPattern | null {
  const size = 8;
  const tile = globalThis.document?.createElement('canvas');
  const ctx = tile?.getContext('2d');
  if (!tile || !ctx) return null;
  tile.width = size;
  tile.height = size;
  ctx.fillStyle = c.chartBar;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = c.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  // Two segments, so the stripes join across tiles.
  ctx.moveTo(0, size);
  ctx.lineTo(size, 0);
  ctx.moveTo(-size / 2, size / 2);
  ctx.lineTo(size / 2, -size / 2);
  ctx.moveTo(size / 2, size + size / 2);
  ctx.lineTo(size + size / 2, size / 2);
  ctx.stroke();
  return ctx.createPattern(tile, 'repeat');
}

/** The part of an earlier bar the sentence compares, when it has one. */
const sameDaysOf = (b: ComparisonBar): number | null =>
  !b.current && b.sameDays != null ? b.sameDays : null;

/**
 * Bar data: earlier periods light, the current one ink, hatched while partial. Two stacked
 * datasets: the lower one is the whole bar, or an earlier bar's same-day part in the control
 * grey (D-30 A2); the upper one is the rest of a split bar, light, and 0 elsewhere.
 */
export function comparisonBarData(
  c: ChartColors,
  bars: readonly ComparisonBar[],
): ChartData<'bar'> {
  const hatch = bars.some((b) => b.current && b.partial) ? hatchPattern(c) : null;
  const shape = {
    borderSkipped: false,
    maxBarThickness: 56,
    categoryPercentage: 0.7,
    barPercentage: 0.9,
  } as const;
  return {
    labels: bars.map((b) => b.label),
    datasets: [
      {
        ...shape,
        data: bars.map((b) => sameDaysOf(b) ?? b.value),
        backgroundColor: bars.map((b) => {
          if (sameDaysOf(b) != null) return c.borderControl;
          if (!b.current) return c.chartBar;
          return b.partial && hatch ? hatch : c.accent;
        }),
        hoverBackgroundColor: bars.map((b) => {
          if (b.current) return c.accent;
          return sameDaysOf(b) != null ? c.textMuted : c.chartOther;
        }),
        borderColor: bars.map((b) => (b.current && b.partial ? c.accent : 'transparent')),
        borderWidth: bars.map((b) => (b.current && b.partial ? 1.5 : 0)),
        borderRadius: bars.map((b) => {
          const same = sameDaysOf(b);
          return same != null && b.value - same > 0 ? LOWER_RADIUS : BAR_RADIUS;
        }),
      },
      {
        ...shape,
        data: bars.map((b) => {
          const same = sameDaysOf(b);
          return same == null ? 0 : Math.max(b.value - same, 0);
        }),
        backgroundColor: c.chartBar,
        hoverBackgroundColor: c.chartOther,
        borderWidth: 0,
        borderRadius: UPPER_RADIUS,
      },
    ],
  };
}

/**
 * The comparison chart's options: no legend, no y axis (the values are in the labels, the tooltip
 * and the text alternative), muted period labels under the bars. `valueLabels` leaves room above
 * the bars for barValueLabels. A tap or hover shows the bar's lines (spec §9 item 12): its value,
 * and for a split bar its same-day part too.
 */
export function comparisonBarOptions(
  c: ChartColors,
  opts: {
    valueLabels: boolean;
    tooltipTitle: (index: number) => string;
    /** The tooltip's lines for a bar. */
    tooltipLines: (index: number) => string[];
  },
): ChartOptions<'bar'> {
  return {
    ...motion(),
    maintainAspectRatio: false,
    layout: { padding: { top: opts.valueLabels ? 22 : 4 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        // Either part of a split bar shows the bar's tooltip, once.
        mode: 'index',
        filter: (item) => item.datasetIndex === 0,
        backgroundColor: c.surface,
        titleColor: c.text,
        bodyColor: c.textSecondary,
        borderColor: c.border,
        borderWidth: 1,
        padding: 10,
        titleFont: chartFont(),
        bodyFont: chartFont(),
        displayColors: false,
        rtl: true,
        callbacks: {
          title: (items) => (items[0] ? opts.tooltipTitle(items[0].dataIndex) : ''),
          label: (item) => opts.tooltipLines(item.dataIndex),
        },
      },
    },
    scales: {
      x: {
        stacked: true,
        grid: { display: false },
        border: { display: false },
        ticks: axisTicks(c),
      },
      y: { stacked: true, display: false, beginAtZero: true },
    },
  };
}

/**
 * Draws each bar's value above it (tablet and desktop; the phone has none, spec §9 item 12).
 * An inline plugin of the one chart that uses it, not a registered one.
 */
export function barValueLabels(c: ChartColors, format: (v: number) => string): Plugin<'bar'> {
  return {
    id: 'wfBarValueLabels',
    afterDatasetsDraw(chart: Chart<'bar'>) {
      const { ctx } = chart;
      const datasets = chart.data.datasets;
      const metas = datasets.map((_, i) => chart.getDatasetMeta(i));
      const font = chartFont();
      ctx.save();
      ctx.fillStyle = c.textSecondary;
      ctx.font = `${font.size}px ${font.family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      // The whole bar's value, above its top: the stacked parts summed (comparisonBarData).
      metas[0]?.data.forEach((bar, i) => {
        const value = datasets.reduce((sum, d) => sum + (Number(d.data[i]) || 0), 0);
        if (!Number.isFinite(value)) return;
        const top = Math.min(...metas.map((m) => m.data[i]?.y ?? bar.y));
        ctx.fillText(format(value), bar.x, top - 6);
      });
      ctx.restore();
    },
  };
}

/**
 * The chart colors, read from the tokens once, on first use (the app is light only, G3-05).
 * Pages read `colors()` inside the computeds that build chart data and options.
 */
@Injectable({ providedIn: 'root' })
export class ChartColorsService {
  readonly colors = computed(() => readChartColors());
}
