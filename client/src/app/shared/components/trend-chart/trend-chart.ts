import { Component, input } from '@angular/core';
import { ChartModule } from 'primeng/chart';

@Component({
  selector: 'app-trend-chart',
  standalone: true,
  imports: [ChartModule],
  template: `
    <p-chart
      type="line"
      [data]="data()"
      [options]="options()"
      [height]="height()">
    </p-chart>
  `,
})
export class TrendChartComponent {
  // Signal inputs: the app is zoneless, so the chart re-renders whenever the parent's signals change.
  readonly data = input.required<any>();
  readonly options = input.required<any>();
  readonly height = input('240px');
}