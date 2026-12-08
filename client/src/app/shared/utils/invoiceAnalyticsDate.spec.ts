import {
  formatDateLocal,
  formatMonthLabel,
  getTrendWindow,
  isSameMonth,
  monthsBetweenInclusive,
  parseDateOnlyLocal,
  toWholeShekels,
} from './invoiceAnalyticsDate';

describe('invoiceAnalyticsDate', () => {
  describe('formatDateLocal', () => {
    it('formats a local date as YYYY-MM-DD with zero padding', () => {
      expect(formatDateLocal(new Date(2026, 0, 5))).toBe('2026-01-05');
      expect(formatDateLocal(new Date(2026, 11, 31))).toBe('2026-12-31');
    });
  });

  describe('parseDateOnlyLocal', () => {
    it('parses YYYY-MM-DD as local midnight, not UTC', () => {
      const d = parseDateOnlyLocal('2026-03-09');

      expect(d.getFullYear()).toBe(2026);
      expect(d.getMonth()).toBe(2);
      expect(d.getDate()).toBe(9);
      expect(d.getHours()).toBe(0);
    });

    it('round-trips with formatDateLocal', () => {
      expect(formatDateLocal(parseDateOnlyLocal('2024-02-29'))).toBe('2024-02-29');
    });
  });

  describe('getTrendWindow', () => {
    // Fixed "now": 8 Dec 2026, 15:30 local time.
    const now = new Date(2026, 11, 8, 15, 30);

    beforeEach(() => {
      jasmine.clock().install();
      jasmine.clock().mockDate(now);
    });

    afterEach(() => jasmine.clock().uninstall());

    it('uses an explicit date range when both ends are given', () => {
      const from = new Date(2026, 0, 1);
      const to = new Date(2026, 1, 1);

      expect(getTrendWindow('monthly', [from, to])).toEqual({ from, to });
    });

    it('ignores a date range missing its end and falls back to the default window', () => {
      const w = getTrendWindow('yearly', [new Date(2020, 0, 1)]);

      expect(w.from).toEqual(new Date(2022, 0, 1));
    });

    it('ignores a date range missing its start', () => {
      const w = getTrendWindow('yearly', [undefined as unknown as Date, new Date(2020, 0, 1)]);

      expect(w.from).toEqual(new Date(2022, 0, 1));
    });

    it('daily: the last 30 days, today included', () => {
      const w = getTrendWindow('daily');

      expect(w.from).toEqual(new Date(2026, 10, 9));
      expect(w.to).toEqual(now);
    });

    it('weekly: 11 weeks back from today', () => {
      const w = getTrendWindow('weekly');

      expect(w.from).toEqual(new Date(2026, 8, 22)); // 8 Dec − 77 days
      expect(w.to).toEqual(now);
    });

    it('monthly: from the first of the month five months back', () => {
      const w = getTrendWindow('monthly');

      expect(w.from).toEqual(new Date(2026, 6, 1)); // 1 Jul 2026
      expect(w.to).toEqual(now);
    });

    it('yearly: from 1 January four years back', () => {
      const w = getTrendWindow('yearly');

      expect(w.from).toEqual(new Date(2022, 0, 1));
      expect(w.to).toEqual(now);
    });
  });

  describe('monthsBetweenInclusive', () => {
    it('counts calendar months touched, both ends inclusive', () => {
      expect(monthsBetweenInclusive(new Date(2026, 0, 15), new Date(2026, 0, 15))).toBe(1);
      expect(monthsBetweenInclusive(new Date(2026, 0, 31), new Date(2026, 1, 1))).toBe(2);
      expect(monthsBetweenInclusive(new Date(2026, 0, 1), new Date(2026, 3, 30))).toBe(4);
    });

    it('crosses year boundaries', () => {
      expect(monthsBetweenInclusive(new Date(2025, 10, 1), new Date(2026, 1, 1))).toBe(4);
    });

    it('never returns less than 1, even for a reversed range', () => {
      expect(monthsBetweenInclusive(new Date(2026, 5, 1), new Date(2026, 0, 1))).toBe(1);
    });
  });

  describe('isSameMonth', () => {
    const ref = new Date(2026, 11, 8);

    it('is true for another day in the same month and year', () => {
      expect(isSameMonth(new Date(2026, 11, 31), ref)).toBeTrue();
    });

    it('is false for the same month in another year', () => {
      expect(isSameMonth(new Date(2025, 11, 8), ref)).toBeFalse();
    });

    it('is false for another month in the same year', () => {
      expect(isSameMonth(new Date(2026, 10, 8), ref)).toBeFalse();
    });
  });

  describe('formatMonthLabel', () => {
    it('formats as the Hebrew month name and year', () => {
      const label = formatMonthLabel(new Date(2026, 11, 1));

      expect(label).toContain('דצמבר');
      expect(label).toContain('2026');
    });
  });

  describe('toWholeShekels', () => {
    it('rounds to the nearest whole shekel', () => {
      expect(toWholeShekels(120.4)).toBe(120);
      expect(toWholeShekels(120.5)).toBe(121);
    });

    it('turns NaN and Infinity into 0', () => {
      expect(toWholeShekels(NaN)).toBe(0);
      expect(toWholeShekels(Infinity)).toBe(0);
      expect(toWholeShekels(-Infinity)).toBe(0);
    });

    it('turns -0 (e.g. -0.4 rounded) into 0', () => {
      expect(Object.is(toWholeShekels(-0.4), 0)).toBeTrue();
    });

    it('keeps real negative amounts', () => {
      expect(toWholeShekels(-12.6)).toBe(-13);
    });
  });
});
