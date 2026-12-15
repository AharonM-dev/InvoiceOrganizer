import { COPY } from '../../../core/copy/he';
import type { PeriodDto, PeriodState, WaitingItem } from './period.models';

/*
 * Pure helpers of the home screen: dates, labels and amounts, with no Angular. Dates are the API's
 * `yyyy-MM-dd` strings, read as calendar dates (never through UTC), so a period never shifts a day.
 */

const copy = COPY.period;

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

/** "אוקטובר 2026" for one month, "נוב–דצמ 2026" for two (from the start and end, inclusive). */
export function periodLabel(start: string, end: string): string {
  const [sy, sm] = parseYmd(start);
  const [ey, em] = parseYmd(end);
  if (sy === ey && sm === em) return `${copy.months[sm - 1]} ${sy}`;
  const from = copy.monthsShort[sm - 1];
  const to = copy.monthsShort[em - 1];
  return sy === ey ? `${from}–${to} ${sy}` : `${from} ${sy}–${to} ${ey}`;
}

/** The chart's bar label: "נוב" for one month, "נוב–דצמ" for two. */
export function periodShortLabel(start: string, end: string): string {
  const [, sm] = parseYmd(start);
  const [, em] = parseYmd(end);
  return sm === em
    ? copy.monthsShort[sm - 1]
    : `${copy.monthsShort[sm - 1]}–${copy.monthsShort[em - 1]}`;
}

/** "12/11": a day and month, as the state line words a date (spec §5.2). */
export function dayMonth(value: string): string {
  const [, m, d] = parseYmd(value);
  return `${d}/${m}`;
}

/** "31.12": the end date in "עד 31.12 · עוד 17 ימים" (spec §5.2 additions). */
export function dayMonthDotted(value: string): string {
  const [, m, d] = parseYmd(value);
  return `${d}.${m}`;
}

/** The local calendar date of an ISO date and time (the export's `exportedAt`, in UTC). */
export function localDateOf(isoDateTime: string): string {
  return toYmd(new Date(isoDateTime));
}

/** Whole days from `today` to `end`, both `yyyy-MM-dd`: 0 on the last day. */
export function daysBetween(today: string, end: string): number {
  const [ty, tm, td] = parseYmd(today);
  const [ey, em, ed] = parseYmd(end);
  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
}

/** Whether `date` falls in [start, end]; plain string order works for `yyyy-MM-dd`. */
export function inPeriod(date: string, period: Pick<PeriodDto, 'start' | 'end'>): boolean {
  const day = date.slice(0, 10);
  return day >= period.start && day <= period.end;
}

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

/** "‎+₪9.00" / "‎−₪9.00": a difference, always signed. */
export function formatIlsSigned(amount: number): string {
  const text = formatIls(Math.abs(amount));
  if (Math.abs(amount) < 0.005) return text;
  return `‎${amount > 0 ? '+' : '−'}${text}`;
}

/** The lead figure in two parts, so the agorot can be drawn smaller: "₪1,234" and ".56". */
export function splitIls(amount: number): { whole: string; agorot: string } {
  const text = formatIls(amount);
  const dot = text.lastIndexOf('.');
  return { whole: text.slice(0, dot), agorot: text.slice(dot) };
}

/** The tag word of a period state; `no-invoices` has none (G4-01 b). */
export function stateTag(state: PeriodState): string | null {
  switch (state) {
    case 'open':
      return COPY.status.open;
    case 'ready':
      return COPY.status.ready;
    case 'awaiting-send':
      return COPY.status.awaitingSend;
    case 'sent':
      return COPY.status.sent;
    default:
      return null;
  }
}

/** The status colour of a period state's tag (spec §5.4). */
export function stateTone(state: PeriodState): 'neutral' | 'success' {
  return state === 'ready' || state === 'sent' ? 'success' : 'neutral';
}

/** A period in the picker: "16 חשבוניות · מוכנה לייצוא" (spec §5.2 additions). */
export function pickerDetail(period: PeriodDto): string {
  const tag = stateTag(period.state);
  if (!tag) return copy.noInvoices;
  return `${copy.invoices(period.invoiceCount)} · ${tag}`;
}

/** A waiting row's name: the supplier, or what the file is while there's no name. */
export function waitingName(item: WaitingItem): string {
  const name = item.supplierName?.trim();
  if (name) return name;
  if (item.fileType === 'pdf') return COPY.waiting.pdf;
  if (item.fileType === '') return COPY.waiting.document;
  return COPY.waiting.image;
}

/**
 * The comparison's percentage: the current figure against the average of the earlier periods,
 * rounded. null when there's nothing to compare with (no earlier period, or an average of 0).
 */
export function comparisonPercent(current: number, average: number | null): number | null {
  if (average === null || average <= 0) return null;
  return Math.round(((current - average) / average) * 100);
}
