import { ReportTrendBuilder } from './report-trend';

// Labels are locale-formatted by the builder; build the expected ones the same way
// so the tests check which buckets exist, not the browser's ICU punctuation.
const dayLabel = (d: Date) => d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' });
const monthLabel = (d: Date) =>
  d.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });

describe('ReportTrendBuilder', () => {
  const builder = new ReportTrendBuilder();

  describe('daily', () => {
    const window = { from: new Date(2026, 11, 1), to: new Date(2026, 11, 4) };

    it('has one bucket per day of the window, both ends inclusive', () => {
      const result = builder.build([], 'daily', window);

      expect(result.labels).toEqual([1, 2, 3, 4].map((day) => dayLabel(new Date(2026, 11, day))));
      expect(result.datasets[0].data).toEqual([0, 0, 0, 0]);
    });

    it('places each row on its date and fills missing days with 0', () => {
      const rows = [
        { date: '2026-12-02', total: 150 },
        { date: '2026-12-04', total: null }, // no total counts as 0
        { date: '2026-11-30', total: 999 }, // outside the window, ignored
      ];

      expect(builder.build(rows, 'daily', window).datasets[0].data).toEqual([0, 150, 0, 0]);
    });

    it('does not mutate the window it is given', () => {
      const from = new Date(2026, 11, 1);
      builder.build([], 'daily', { from, to: new Date(2026, 11, 3) });

      expect(from).toEqual(new Date(2026, 11, 1));
    });
  });

  describe('weekly', () => {
    // Wed 2 Dec .. Mon 21 Dec 2026; weeks start on Sunday.
    const window = { from: new Date(2026, 11, 2), to: new Date(2026, 11, 21) };

    it('starts from the Sunday on or before the window start, one bucket per week', () => {
      const result = builder.build([], 'weekly', window);

      expect(result.labels).toEqual(
        [29, 6, 13, 20].map((day, i) => dayLabel(new Date(2026, i === 0 ? 10 : 11, day))),
      );
    });

    it('matches rows by weekStart and fills missing weeks with 0', () => {
      const rows = [
        { weekStart: '2026-11-29', total: 80 },
        { weekStart: '2026-12-13', total: 0 },
        { weekStart: '2026-12-20', total: 45.5 },
      ];

      expect(builder.build(rows, 'weekly', window).datasets[0].data).toEqual([80, 0, 0, 45.5]);
    });
  });

  describe('monthly', () => {
    // Mid-month ends: the buckets still run from the first of the start month.
    const window = { from: new Date(2026, 9, 15), to: new Date(2026, 11, 8) };

    it('has one bucket per calendar month touched by the window', () => {
      const result = builder.build([], 'monthly', window);

      expect(result.labels).toEqual([9, 10, 11].map((m) => monthLabel(new Date(2026, m, 1))));
    });

    it('matches rows by year and 1-based month', () => {
      const rows = [
        { year: 2026, month: 10, total: 300 },
        { year: 2026, month: 12, total: undefined },
        { year: 2025, month: 11, total: 999 }, // wrong year, ignored
      ];

      expect(builder.build(rows, 'monthly', window).datasets[0].data).toEqual([300, 0, 0]);
    });
  });

  describe('yearly (and any other range)', () => {
    const window = { from: new Date(2024, 5, 1), to: new Date(2026, 1, 1) };

    it('has one bucket per calendar year, labelled with the year', () => {
      const rows = [
        { year: 2024, total: 1000 },
        { year: 2025, total: null }, // no total counts as 0
        { year: 2026, total: 250 },
      ];

      const result = builder.build(rows, 'yearly', window);

      expect(result.labels).toEqual(['2024', '2025', '2026']);
      expect(result.datasets[0].data).toEqual([1000, 0, 250]);
    });

    it('treats an unknown range as yearly', () => {
      expect(builder.build([{ year: 2025, total: 7 }], 'other', window).datasets[0].data).toEqual([
        0, 7, 0,
      ]);
    });
  });
});
