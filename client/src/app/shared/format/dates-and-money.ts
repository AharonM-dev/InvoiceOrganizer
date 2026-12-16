import { COPY } from '../../core/copy/he';

/*
 * Dates and amounts as the screens show them, with no Angular. Shared by home (features/period)
 * and the invoices list; moved here from features/period/data-access/period-format.ts unchanged.
 *
 * Dates are the API's `yyyy-MM-dd` strings, read as calendar dates (never through UTC), so a date
 * never shifts a day. Amounts have two decimals and the minus sign "−", never "-₪0.00".
 */

/** A `yyyy-MM-dd` string as [year, month 1–12, day]. */
export function parseYmd(value: string): [number, number, number] {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return [y, m, d];
}

/** Whether `value` is a real calendar date written `yyyy-MM-dd`. */
export function isYmd(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = parseYmd(value);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A local date as `yyyy-MM-dd`. */
export function toYmd(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "06/12/2026": how a list shows a date. */
export function formatDmy(value: string): string {
  const [y, m, d] = parseYmd(value);
  return `${pad(d)}/${pad(m)}/${y}`;
}

/** "אוקטובר 2026" for one month, "נוב–דצמ 2026" for two (from the start and end, inclusive). */
export function periodLabel(start: string, end: string): string {
  const { months, monthsShort } = COPY.period;
  const [sy, sm] = parseYmd(start);
  const [ey, em] = parseYmd(end);
  if (sy === ey && sm === em) return `${months[sm - 1]} ${sy}`;
  const from = monthsShort[sm - 1];
  const to = monthsShort[em - 1];
  return sy === ey ? `${from}–${to} ${sy}` : `${from} ${sy}–${to} ${ey}`;
}

// ---- Amounts ----

const ils = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'ILS',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "₪1,234.56"; never "-₪0.00". */
export function formatIls(amount: number): string {
  const value = Object.is(amount, -0) || Math.abs(amount) < 0.005 ? 0 : amount;
  return ils.format(value).replace('-', '−');
}

/**
 * An invoice's own amount in its currency: "₪1,234.56", or "$1,234.56" for a USD invoice. The
 * server never converts currencies, so a foreign invoice keeps its own sign.
 */
export function formatMoney(amount: number, currency: string | null | undefined): string {
  const code = (currency ?? '').trim().toUpperCase();
  if (!code || code === 'ILS') return formatIls(amount);
  try {
    const value = Math.abs(amount) < 0.005 ? 0 : amount;
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
      .format(value)
      .replace('-', '−');
  } catch {
    // Not an ISO 4217 code: the number with the code after it.
    return `${formatIls(amount).replace('₪', '')} ${code}`;
  }
}
