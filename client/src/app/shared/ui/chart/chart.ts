import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PendingTasks,
  afterRenderEffect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  ChartData,
  ChartOptions,
  ChartType,
  DoughnutController,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  Plugin,
  PointElement,
  Tooltip,
} from 'chart.js';
import { chartFont } from '../../../core/theme/chart-theme';

/*
 * The only place that imports chart.js at runtime (FRONTEND_DESIGN_PLAN.md section 4.3).
 * Register just what the app draws: line, doughnut and bar charts, the area fill, the legend and
 * the tooltip. A new chart type registers its controller and elements here.
 */
Chart.register(
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Filler,
  DoughnutController,
  ArcElement,
  Legend,
  Tooltip,
);

/** Longest wait for the chart font before drawing with the fallback font anyway. */
export const CHART_FONT_TIMEOUT_MS = 1500;
/** Hebrew, digits and the shekel sign, so every subset (unicode-range) the labels use loads. */
// eslint-disable-next-line local/no-hebrew-text -- a font-loading sample, never shown
const CHART_FONT_SAMPLE = 'אבג 0123456789 ₪';
let chartFontLoad: Promise<void> | undefined;

/**
 * Settles once the chart font (chart-theme: the app family at the micro size, regular for labels
 * and bold for tooltip titles) is loaded, or after CHART_FONT_TIMEOUT_MS, so a font that fails
 * never blocks a chart. Chart.js measures label text when it creates a chart and keeps those
 * widths, so a chart drawn before the web font loads keeps the fallback font's layout. Waiting
 * on `document.fonts.ready` is not enough: it only covers loads already in progress, and the
 * chart may be the font's first user. `document.fonts.load()` starts the load. Charts created
 * while it is in progress share one wait.
 */
export function chartFontReady(): Promise<void> {
  const { family, size } = chartFont();
  const fonts = [`400 ${size}px ${family}`, `700 ${size}px ${family}`];
  if (fonts.every((font) => document.fonts.check(font, CHART_FONT_SAMPLE))) {
    return Promise.resolve();
  }
  chartFontLoad ??= Promise.race([
    Promise.all(fonts.map((font) => document.fonts.load(font, CHART_FONT_SAMPLE))).then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((resolve) => setTimeout(resolve, CHART_FONT_TIMEOUT_MS)),
  ]).finally(() => (chartFontLoad = undefined));
  return chartFontLoad;
}

/**
 * A Chart.js chart on a responsive canvas. The chart is created after the first render once the
 * chart font is loaded (`chartFontReady`), and updated in place (`chart.update()`) when `data` or
 * `options` change; only a new `type` or `plugins` list re-creates it. Styling comes from the
 * caller (see core/theme/chart-theme.ts).
 *
 * The host is a positioned block, sized by `height` (or by CSS), that Chart.js fills.
 * The canvas is an image to assistive technology, named by the required `label`.
 */
@Component({
  selector: 'app-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas role="img" [attr.aria-label]="label()"></canvas>`,
  styles: `
    :host {
      display: block;
      position: relative;
    }
  `,
  host: { '[style.height]': 'height()' },
})
export class ChartComponent<TType extends ChartType = ChartType> {
  readonly type = input.required<TType>();
  readonly data = input.required<ChartData<TType>>();
  readonly options = input.required<ChartOptions<TType>>();
  /** Accessible name of the chart image: a short Hebrew description of what it shows. */
  readonly label = input.required<string>();
  /** Any CSS length, e.g. '240px'. */
  readonly height = input<string>();
  /** Inline plugins of this chart only (e.g. value labels), given when it is created. */
  readonly plugins = input<Plugin<TType>[]>([]);

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart?: Chart<TType>;
  /** The type and options object the chart currently holds. */
  private drawn?: { type: TType; options: ChartOptions<TType>; plugins: Plugin<TType>[] };

  /** True once the chart font has loaded (or the wait timed out). */
  private readonly fontReady = signal(false);

  constructor() {
    afterRenderEffect(() => {
      if (this.fontReady()) this.render(this.type(), this.data(), this.options(), this.plugins());
    });

    // The app is not stable while a chart waits for its font (tests and whenStable() see it).
    const taskDone = inject(PendingTasks).add();
    void chartFontReady().then(() => {
      this.fontReady.set(true);
      taskDone();
    });

    // A component destroyed while waiting creates nothing: its render effect is gone with it.
    inject(DestroyRef).onDestroy(() => {
      this.chart?.destroy();
      this.chart = undefined;
    });
  }

  private render(
    type: TType,
    data: ChartData<TType>,
    options: ChartOptions<TType>,
    plugins: Plugin<TType>[],
  ): void {
    const chart = this.chart;
    if (chart && this.drawn?.type === type && this.drawn.plugins === plugins) {
      chart.data = data;
      // Chart.js normalizes the options object it is given, so only hand over a new one.
      if (this.drawn.options !== options) chart.options = options;
      chart.update();
    } else {
      chart?.destroy();
      this.chart = new Chart(this.canvas().nativeElement, { type, data, options, plugins });
    }
    this.drawn = { type, options, plugins };
  }
}
