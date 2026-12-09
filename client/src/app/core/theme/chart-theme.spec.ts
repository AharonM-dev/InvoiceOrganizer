import { TestBed } from '@angular/core/testing';
import {
  ChartColors,
  ChartThemeService,
  budgetLineStyle,
  categoryColor,
  categoryDoughnutData,
  categoryDoughnutOptions,
  categoryPalette,
  detailedTrendOptions,
  overviewTrendOptions,
  readChartColors,
  spendAreaStyle,
  spendGradientStyle,
} from './chart-theme';
import { ThemeService } from './theme.service';

/** Distinct, easy-to-trace values; the builders never look at the tokens themselves. */
const COLORS: ChartColors = {
  text: '#000001',
  textSecondary: '#000002',
  textMuted: '#000003',
  accent: '#102030',
  success: '#000005',
  warn: '#000006',
  danger: '#000007',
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
    it('orders accent, secondary text, success, warn, danger, muted text', () => {
      expect(categoryPalette(COLORS)).toEqual([
        COLORS.accent,
        COLORS.textSecondary,
        COLORS.success,
        COLORS.warn,
        COLORS.danger,
        COLORS.textMuted,
      ]);
    });

    it('wraps around after the last color', () => {
      expect(categoryColor(COLORS, 0)).toBe(COLORS.accent);
      expect(categoryColor(COLORS, 5)).toBe(COLORS.textMuted);
      expect(categoryColor(COLORS, 6)).toBe(COLORS.accent);
      expect(categoryColor(COLORS, 7)).toBe(COLORS.textSecondary);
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

    it('overview: legend top-end, muted 11px ticks, horizontal grid only', () => {
      const options = overviewTrendOptions(COLORS);

      expect(options.plugins?.legend).toEqual({
        position: 'top',
        align: 'end',
        labels: { usePointStyle: true, color: COLORS.textSecondary, font: { size: 11 } },
      });
      expect(options.scales).toEqual({
        x: { grid: { display: false }, ticks: { color: COLORS.textMuted, font: { size: 11 } } },
        y: {
          grid: { color: translucentBorder },
          ticks: { color: COLORS.textMuted, font: { size: 11 } },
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
        }),
      );
      expect(options.scales?.['x']?.grid).toEqual({ color: translucentBorder, tickLength: 0 });
      expect(options.scales?.['y']?.grid).toEqual({ color: translucentBorder });

      const yTicks = options.scales?.['y']?.ticks as { callback: (value: number) => string };
      expect(yTicks.callback(1500)).toBe('₪1500');
    });
  });

  describe('ChartThemeService', () => {
    const html = document.documentElement;
    let savedTheme: string | null;
    let savedAttr: string | null;

    beforeEach(() => {
      savedTheme = localStorage.getItem('theme');
      savedAttr = html.getAttribute('data-theme');
      TestBed.resetTestingModule();
    });

    afterEach(() => {
      if (savedTheme === null) localStorage.removeItem('theme');
      else localStorage.setItem('theme', savedTheme);
      if (savedAttr === null) html.removeAttribute('data-theme');
      else html.setAttribute('data-theme', savedAttr);
    });

    it('re-reads the palette and surface after setTheme', () => {
      const themes = TestBed.inject(ThemeService);
      const chartTheme = TestBed.inject(ChartThemeService);

      themes.setTheme('dark');
      const dark = chartTheme.colors();
      themes.setTheme('light');
      const light = chartTheme.colors();

      expect(light).toEqual(readChartColors());
      expect(light.surface).not.toBe(dark.surface);
      expect(categoryPalette(light)).not.toEqual(categoryPalette(dark));
    });
  });
});
