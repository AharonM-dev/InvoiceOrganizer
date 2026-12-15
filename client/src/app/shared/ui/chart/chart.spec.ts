import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Chart, ChartData, ChartOptions } from 'chart.js';
import { CHART_FONT_TIMEOUT_MS, ChartComponent } from './chart';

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

describe('ChartComponent (app-chart) waiting for the chart font', () => {
  let fixture: ComponentFixture<HostComponent>;

  const chart = () => {
    const canvas = fixture.nativeElement.querySelector('app-chart canvas') as HTMLCanvasElement;
    return Chart.getChart(canvas);
  };

  /** The chart font is not loaded yet; its load settles when the returned function is called. */
  function fontStillLoading(): () => void {
    let settle!: () => void;
    spyOn(document.fonts, 'check').and.returnValue(false);
    spyOn(document.fonts, 'load').and.returnValue(
      new Promise<FontFace[]>((resolve) => (settle = () => resolve([]))),
    );
    return settle;
  }

  afterEach(() => fixture.destroy());

  it('creates no chart before the font has loaded, then draws it', async () => {
    const fontLoaded = fontStillLoading();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    expect(chart()).toBeUndefined();

    fontLoaded();
    await fixture.whenStable();

    expect(chart()).toBeDefined();
  });

  it('draws the chart anyway when the font never loads', async () => {
    jasmine.clock().install();
    try {
      fontStillLoading(); // never settled
      fixture = TestBed.createComponent(HostComponent);
      fixture.detectChanges();
      expect(chart()).toBeUndefined();

      jasmine.clock().tick(CHART_FONT_TIMEOUT_MS);
    } finally {
      jasmine.clock().uninstall();
    }
    await fixture.whenStable();

    expect(chart()).toBeDefined();
  });
});
