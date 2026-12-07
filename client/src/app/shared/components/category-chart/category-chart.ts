import { Component, Input } from '@angular/core';
import { ChartModule } from 'primeng/chart';

@Component({
  selector: 'app-category-chart',
  standalone: true,
  imports: [ChartModule],
  template: `
    <p-chart
      type="doughnut"
      [data]="data"
      [options]="options"
      [height]="height">
    </p-chart>
  `,
})
export class CategoryChartComponent {
  @Input({ required: true }) data: any;
  @Input({ required: true }) options: any;
  @Input() height = '180px';
}