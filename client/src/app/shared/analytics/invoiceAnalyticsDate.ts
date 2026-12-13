export function formatDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDateOnlyLocal(dateOnly: string): Date {
  const [year, month, day] = dateOnly.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export type ReportRange = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface TrendWindow {
  from: Date;
  to: Date;
}
export function getTrendWindow(range: ReportRange, dateRange?: Date[]): TrendWindow {
  if (dateRange?.[0] && dateRange?.[1]) {
    return { from: dateRange[0], to: dateRange[1] };
  }
  const today = new Date();

  switch (range) {
    case 'daily':
      return {
        from: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29),
        to: today,
      };
    case 'weekly':
      return {
        from: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7 * 11),
        to: today,
      };
    case 'monthly':
      return { from: new Date(today.getFullYear(), today.getMonth() - 5, 1), to: today };
    case 'yearly':
      return { from: new Date(today.getFullYear() - 4, 0, 1), to: today };
  }
}
/**
 * Number of calendar months touched by [from, to], both ends inclusive.
 * 2026-01-15 .. 2026-01-15 -> 1, 2026-01-31 .. 2026-02-01 -> 2, 2026-01-01 .. 2026-04-30 -> 4.
 * Never less than 1, so it is always safe to divide by.
 */
export function monthsBetweenInclusive(from: Date, to: Date): number {
  const months =
    (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth()) + 1;
  return Math.max(months, 1);
}

/** True when the month and year of `date` are those of `ref`. */
export function isSameMonth(date: Date, ref: Date): boolean {
  return date.getFullYear() === ref.getFullYear() && date.getMonth() === ref.getMonth();
}

/** Hebrew "month year" label, e.g. "דצמבר 2026". */
export function formatMonthLabel(d: Date): string {
  return d.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
}

/**
 * Rounds a shekel amount to whole shekels for display. Turns NaN/Infinity into 0
 * and -0 into 0, so the UI never shows "NaN" or "-₪0".
 */
export function toWholeShekels(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value) || 0;
}
