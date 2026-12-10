import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Chart, ChartData, ChartOptions } from 'chart.js';
import {
  ChartThemeService,
  LineChartData,
  budgetLineStyle,
  overviewTrendOptions,
  readChartColors,
} from '../../../core/theme/chart-theme';
import { ThemeService } from '../../../core/theme/theme.service';
import { ChartComponent } from './chart';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartComponent],
  template: `
    @if (shown()) {
      <app-chart
        [type]="type()"
        [data]="data()"
        [options]="options()"
        [label]="label()"
        height="120px"
      />
    }
  `,
})
class HostComponent {
  readonly shown = signal(true);
  readonly type = signal<'line' | 'doughnut'>('line');
  readonly data = signal<ChartData<'line' | 'doughnut'>>({
    labels: ['a', 'b'],
    datasets: [{ data: [1, 2] }],
  });
  readonly options = signal<ChartOptions<'line' | 'doughnut'>>({ animation: false });
  readonly label = signal('מגמת הוצאות');
}

describe('ChartComponent (app-chart)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const canvas = () =>
    fixture.nativeElement.querySelector('app-chart canvas') as HTMLCanvasElement | null;
  const chart = () => Chart.getChart(canvas()!);
  // The config type is a union whose per-dataset variant has no `type`; the runtime always has it.
  const chartType = () => (chart()!.config as { type?: string }).type;

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it('draws a chart of the given type on its canvas, in a block sized by height', () => {
    const el = fixture.nativeElement.querySelector('app-chart') as HTMLElement;

    expect(chart()).toBeDefined();
    expect(chartType()).toBe('line');
    expect(canvas()!.getAttribute('role')).toBe('img');
    expect(getComputedStyle(el).display).toBe('block');
    expect(getComputedStyle(el).position).toBe('relative');
    expect(el.style.height).toBe('120px');
  });

  it('names the chart image with its label, and follows a label change', async () => {
    expect(canvas()!.getAttribute('aria-label')).toBe('מגמת הוצאות');

    host.label.set('התפלגות לפי קטגוריה');
    await fixture.whenStable();

    expect(canvas()!.getAttribute('aria-label')).toBe('התפלגות לפי קטגוריה');
  });

  it('updates the same chart in place when the data changes', async () => {
    const first = chart()!;
    const update = spyOn(first, 'update').and.callThrough();
    const next = { labels: ['x', 'y', 'z'], datasets: [{ data: [3, 4, 5] }] };

    host.data.set(next);
    await fixture.whenStable();

    expect(chart()).toBe(first);
    expect(update).toHaveBeenCalledTimes(1);
    expect(first.data.labels).toEqual(['x', 'y', 'z']);
  });

  it('updates the same chart in place when the options change', async () => {
    const first = chart()!;
    const update = spyOn(first, 'update').and.callThrough();

    host.options.set({ animation: false, plugins: { legend: { display: false } } });
    await fixture.whenStable();

    expect(chart()).toBe(first);
    expect(update).toHaveBeenCalledTimes(1);
    expect(first.options.plugins?.legend?.display).toBeFalse();
  });

  it('re-creates the chart when the type changes', async () => {
    const first = chart()!;

    host.type.set('doughnut');
    await fixture.whenStable();

    expect(chart()).not.toBe(first);
    expect(chartType()).toBe('doughnut');
  });

  it('destroys the chart when the component is removed', async () => {
    const drawnOn = canvas()!;
    expect(Chart.getChart(drawnOn)).toBeDefined();

    host.shown.set(false);
    await fixture.whenStable();

    expect(Chart.getChart(drawnOn)).toBeUndefined();
  });
});

/** Builds its chart from ChartThemeService.colors inside computeds, the way Dashboard and Reports do. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartComponent],
  template: `<app-chart type="line" [data]="data()" [options]="options()" label="מגמה" />`,
})
class ThemedHostComponent {
  private readonly colors = inject(ChartThemeService).colors;
  readonly data = computed<LineChartData>(() => ({
    labels: ['a', 'b'],
    datasets: [{ data: [1, 2], ...budgetLineStyle(this.colors()) }],
  }));
  readonly options = computed<ChartOptions<'line'>>(() => ({
    ...overviewTrendOptions(this.colors()),
    animation: false,
  }));
}

describe('ChartComponent (app-chart) with the chart theme', () => {
  const html = document.documentElement;
  let savedTheme: string | null;
  let savedAttr: string | null;
  let themes: ThemeService;
  let fixture: ComponentFixture<ThemedHostComponent>;

  const chart = () =>
    Chart.getChart(fixture.nativeElement.querySelector('app-chart canvas') as HTMLCanvasElement)!;

  beforeEach(async () => {
    savedTheme = localStorage.getItem('theme');
    savedAttr = html.getAttribute('data-theme');
    themes = TestBed.inject(ThemeService);
    themes.setTheme('dark');
    fixture = TestBed.createComponent(ThemedHostComponent);
    await fixture.whenStable();
  });

  afterEach(() => {
    fixture.destroy();
    if (savedTheme === null) localStorage.removeItem('theme');
    else localStorage.setItem('theme', savedTheme);
    if (savedAttr === null) html.removeAttribute('data-theme');
    else html.setAttribute('data-theme', savedAttr);
  });

  it('recolors the same chart in place after a theme switch', async () => {
    const first = chart();
    const dark = readChartColors();
    expect(first.data.datasets[0].borderColor).toBe(dark.textMuted);
    const update = spyOn(first, 'update').and.callThrough();

    themes.setTheme('light');
    await fixture.whenStable();

    const light = readChartColors();
    expect(light.textMuted).not.toBe(dark.textMuted);
    expect(chart()).toBe(first);
    expect(update).toHaveBeenCalledTimes(1);
    expect(first.data.datasets[0].borderColor).toBe(light.textMuted);
    expect(first.options.scales?.['x']?.ticks?.color).toBe(light.textMuted);
  });
});
