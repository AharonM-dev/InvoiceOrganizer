import { COPY } from '../../../core/copy/he';
import { formatIls, parseYmd, toYmd } from '../../../shared/format/dates-and-money';
import type { PeriodDto, PeriodState, WaitingItem } from './period.models';

/*
 * Pure helpers of the home screen: dates, labels and amounts, with no Angular. Dates are the API's
 * `yyyy-MM-dd` strings, read as calendar dates (never through UTC), so a period never shifts a day.
 */

// Moved to shared/format for the invoices list (R6.1); re-exported so home's imports stay.
export {
  formatIls,
  isYmd,
  parseYmd,
  periodLabel,
  toYmd,
} from '../../../shared/format/dates-and-money';

const copy = COPY.period;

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
