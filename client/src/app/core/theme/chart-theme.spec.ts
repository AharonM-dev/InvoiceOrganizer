import { TestBed } from '@angular/core/testing';
import {
  ChartColors,
  ChartColorsService,
  budgetLineStyle,
  categoryColor,
  categoryDoughnutData,
  categoryDoughnutOptions,
  categoryPalette,
  chartFont,
  detailedTrendOptions,
  overviewTrendOptions,
  prefersReducedMotion,
  readChartColors,
  spendAreaStyle,
  spendGradientStyle,
} from './chart-theme';

/** Distinct, easy-to-trace values; the builders never look at the tokens themselves. */
const COLORS: ChartColors = {
  text: '#000001',
  textSecondary: '#000002',
  textMuted: '#000003',
  accent: '#102030',
  borderControl: '#000005',
  chartOther: '#000006',
  chartBar: '#000007',
  border: '#405060',
  surface: '#000009',
};

describe('chart theme', () => {
  describe('readChartColors', () => {
    const root = document.documentElement;
    afterEach(() => root.style.removeProperty('--wf-accent'));

    it('resolves every color from the --wf-* tokens of the global stylesheet', () => {
      const colors = readChartColors();

      for (const [name, value] of Object.entries(colors)) {
        expect(value)
          .withContext(name)
          .toMatch(/^#[0-9a-f]{6}$/i);
      }
    });

    it('reads the token at call time', () => {
      root.style.setProperty('--wf-accent', '#abcdef');

      expect(readChartColors().accent).toBe('#abcdef');
    });
  });

  describe('category palette', () => {
    it('runs from ink to light grey, without the status colours', () => {
      expect(categoryPalette(COLORS)).toEqual([
        COLORS.accent,
        COLORS.textMuted,
        COLORS.borderControl,
        COLORS.chartOther,
        COLORS.chartBar,
      ]);
    });

    it('wraps around after the last color', () => {
      expect(categoryColor(COLORS, 0)).toBe(COLORS.accent);
      expect(categoryColor(COLORS, 4)).toBe(COLORS.chartBar);
      expect(categoryColor(COLORS, 5)).toBe(COLORS.accent);
      expect(categoryColor(COLORS, 6)).toBe(COLORS.textMuted);
    });
  });

  describe('category doughnut', () => {
    it('builds one dataset whose slices keep their legend colors, outlined in the surface color', () => {
      const data = categoryDoughnutData(COLORS, [
        { name: 'דלק', value: 120, color: '#111111' },
        { name: 'אחר', value: 30, color: '#222222' },
      ]);

      expect(data).toEqual({
        labels: ['דלק', 'אחר'],
        datasets: [
          {
            data: [120, 30],
            backgroundColor: ['#111111', '#222222'],
            borderColor: COLORS.surface,
            borderWidth: 2,
            hoverOffset: 8,
          },
        ],
      });
    });

    it('hides the Chart.js legend and keeps a 70% cutout', () => {
      expect(categoryDoughnutOptions()).toEqual({
        maintainAspectRatio: false,
        cutout: '70%',
        plugins: { legend: { display: false } },
      });
    });
  });

  describe('trend dataset styles', () => {
    it('fills the overview spend line with a translucent accent', () => {
      expect(spendAreaStyle(COLORS)).toEqual({
        fill: true,
        borderColor: COLORS.accent,
        backgroundColor: 'rgba(16, 32, 48, 0.12)',
        tension: 0.4,
        pointRadius: 0,
        borderWidth: 2,
      });
    });

    it('draws the budget as a dashed muted line', () => {
      expect(budgetLineStyle(COLORS)).toEqual({
        fill: false,
        borderColor: COLORS.textMuted,
        borderDash: [5, 5],
        pointRadius: 0,
        borderWidth: 1.2,
      });
    });

    it('fills the detailed spend line with an accent gradient that fades out', () => {
      const style = spendGradientStyle(COLORS);
      const gradient = jasmine.createSpyObj<CanvasGradient>('gradient', ['addColorStop']);
      const ctx = jasmine.createSpyObj<CanvasRenderingContext2D>('ctx', {
        createLinearGradient: gradient,
      });

      const fill = (style.backgroundColor as (context: unknown) => unknown)({ chart: { ctx } });

      expect(fill).toBe(gradient);
      expect(ctx.createLinearGradient).toHaveBeenCalledWith(0, 0, 0, 400);
      expect(gradient.addColorStop.calls.allArgs()).toEqual([
        [0, 'rgba(16, 32, 48, 0.18)'],
        [1, 'rgba(16, 32, 48, 0)'],
      ]);
      expect(style.borderColor).toBe(COLORS.accent);
      expect(style.pointBackgroundColor).toBe(COLORS.accent);
      expect(style.pointBorderColor).toBe(COLORS.surface);
    });
  });

  describe('trend options', () => {
    const translucentBorder = 'rgba(64, 80, 96, 0.6)';

    const font = {
      family: getComputedStyle(document.documentElement).getPropertyValue('--wf-sans').trim(),
      size: parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--wf-font-size-sm'),
      ),
    };

    it('draws its text in the app family at the micro size', () => {
      expect(font.family).toContain('Rubik');
      expect(font.size).toBe(12);
      expect(chartFont()).toEqual(font);
    });

    it('overview: legend top-end, muted micro ticks, horizontal grid only', () => {
      const options = overviewTrendOptions(COLORS);

      expect(options.plugins?.legend).toEqual({
        position: 'top',
        align: 'end',
        labels: { usePointStyle: true, color: COLORS.textSecondary, font },
      });
      expect(options.scales).toEqual({
        x: { grid: { display: false }, ticks: { color: COLORS.textMuted, font } },
        y: {
          grid: { color: translucentBorder },
          ticks: { color: COLORS.textMuted, font },
        },
      });
      expect(options.scales?.['x']?.ticks).not.toBe(options.scales?.['y']?.ticks);
    });

    it('detailed: no legend, themed tooltip, shekel y ticks', () => {
      const options = detailedTrendOptions(COLORS);

      expect(options.plugins?.legend).toEqual({ display: false });
      expect(options.plugins?.tooltip).toEqual(
        jasmine.objectContaining({
          backgroundColor: COLORS.surface,
          titleColor: COLORS.text,
          bodyColor: COLORS.textSecondary,
          borderColor: COLORS.border,
          titleFont: font,
          bodyFont: font,
        }),
      );
      expect(options.scales?.['x']?.grid).toEqual({ color: translucentBorder, tickLength: 0 });
      expect(options.scales?.['y']?.grid).toEqual({ color: translucentBorder });

      const yTicks = options.scales?.['y']?.ticks as { callback: (value: number) => string };
      expect(yTicks.callback(1500)).toBe('₪1500');
    });
  });

  describe('reduced motion', () => {
    const builders = {
      doughnut: () => categoryDoughnutOptions(),
      overview: () => overviewTrendOptions(COLORS),
      detailed: () => detailedTrendOptions(COLORS),
    };

    function stubReducedMotion(reduce: boolean): void {
      spyOn(window, 'matchMedia').and.returnValue({ matches: reduce } as MediaQueryList);
    }

    it('turns Chart.js animation off when the user asks for reduced motion', () => {
      stubReducedMotion(true);
      expect(prefersReducedMotion()).toBeTrue();
      for (const build of Object.values(builders)) expect(build().animation).toBeFalse();
    });

    it("keeps Chart.js's own animation otherwise", () => {
      stubReducedMotion(false);
      for (const build of Object.values(builders)) expect('animation' in build()).toBeFalse();
    });
  });

  describe('ChartColorsService', () => {
    beforeEach(() => TestBed.resetTestingModule());

    it('serves the colors resolved from the tokens', () => {
      expect(TestBed.inject(ChartColorsService).colors()).toEqual(readChartColors());
    });
  });
});
