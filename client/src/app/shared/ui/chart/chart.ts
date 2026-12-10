import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import {
  ArcElement,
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
  PointElement,
  Tooltip,
} from 'chart.js';

/*
 * The only place that imports chart.js at runtime (FRONTEND_DESIGN_PLAN.md section 4.3).
 * Register just what the app draws: line and doughnut charts, the area fill, the legend and
 * the tooltip. A new chart type registers its controller and elements here.
 */
Chart.register(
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

/**
 * A Chart.js chart on a responsive canvas. The chart is created after the first render and
 * updated in place (`chart.update()`) when `data` or `options` change; only a new `type`
 * re-creates it. Styling comes from the caller (see core/theme/chart-theme.ts).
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

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart?: Chart<TType>;
  /** The type and options object the chart currently holds. */
  private drawn?: { type: TType; options: ChartOptions<TType> };

  constructor() {
    afterRenderEffect(() => this.render(this.type(), this.data(), this.options()));
    inject(DestroyRef).onDestroy(() => {
      this.chart?.destroy();
      this.chart = undefined;
    });
  }

  private render(type: TType, data: ChartData<TType>, options: ChartOptions<TType>): void {
    const chart = this.chart;
    if (chart && this.drawn?.type === type) {
      chart.data = data;
      // Chart.js normalizes the options object it is given, so only hand over a new one.
      if (this.drawn.options !== options) chart.options = options;
      chart.update();
    } else {
      chart?.destroy();
      this.chart = new Chart(this.canvas().nativeElement, { type, data, options });
    }
    this.drawn = { type, options };
  }
}
