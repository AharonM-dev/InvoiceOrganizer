import { Component, Input } from '@angular/core';
import { ChartModule } from 'primeng/chart';

@Component({
  selector: 'app-trend-chart',
  standalone: true,
  imports: [ChartModule],
  template: `
    <p-chart
      type="line"
      [data]="data"
      [options]="options"
      [height]="height">
    </p-chart>
  `,
})
export class TrendChartComponent {
  @Input({ required: true }) data: any;
  @Input({ required: true }) options: any;
  @Input() height = '240px';
}