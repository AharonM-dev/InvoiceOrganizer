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
export function getMonthsCount(dateRange?: Date[]): number {
  if (dateRange?.[0] && dateRange?.[1]) {
    const from = dateRange[0];
    const to = dateRange[1];

    const months =
      (to.getFullYear() - from.getFullYear()) * 12 +
      (to.getMonth() - from.getMonth()) +
      1;

    return Math.max(months, 1);
  }

  return 1;
}