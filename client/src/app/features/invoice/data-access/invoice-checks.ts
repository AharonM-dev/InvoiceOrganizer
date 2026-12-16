import {
  AllocationThreshold,
  DocumentType,
  ExtractionCheck,
} from '../../../shared/data-access/invoices/invoice.model';
import { lineAmount, roundAgorot } from './invoice-draft';

/*
 * The server's checks (ExtractedDataValidator.cs), run again in the client as the user types, so a
 * warning appears or clears at once (spec §5.2a). Same codes, same tolerances, same order. Pure.
 *
 * One difference, on purpose: the lines are summed as unit price × quantity, the amount the screen
 * shows as "סכום הפריטים" and the server saves. The server sums the printed line amounts where it
 * has them; on a draft as read the two are the same unless a line differs, which `line-mismatch`
 * reports anyway.
 */

/** Base tolerance for amounts (a few agorot of rounding). */
export const AMOUNT_TOLERANCE = 0.05;

/** Older than this, a date is flagged as a likely misread year. */
export const MAX_AGE_YEARS = 7;

export interface CheckLine {
  unitPrice: number | null;
  quantity: number | null;
  /** The line amount printed on the document, if read. */
  lineTotal: number | null;
}

export interface CheckInput {
  lines: readonly CheckLine[];
  subtotal: number | null;
  vatAmount: number | null;
  total: number | null;
  supplierTaxId: string | null;
  /** ISO date, YYYY-MM-DD. */
  invoiceDate: string | null;
  documentType: DocumentType | null;
  allocationNumber: string | null;
  /** As entered or read; blank means shekels. */
  currency: string | null;
}

export interface CheckOptions {
  /** "YYYY-MM-DD", the local date. */
  today: string;
  /** The allocation-number schedule; null when it could not be read (no allocation check). */
  thresholds: readonly AllocationThreshold[] | null;
  /**
   * Report a draft with no lines (`no-lines`). Only for a document as read: by hand, an invoice
   * without lines is normal (D-29).
   */
  reportNoLines: boolean;
  /**
   * Typed by hand (no document was read): amounts without VAT get `vat-missing` (D-30, B1). The
   * server's mirror takes the same flag; it checks drafts as read, so it never sets it today.
   */
  manual: boolean;
}

export function runChecks(input: CheckInput, options: CheckOptions): ExtractionCheck[] {
  const checks: ExtractionCheck[] = [];
  checkLines(input, options, checks);
  checkTotals(input, checks);
  if (options.manual) checkVatEntered(input, checks);
  checkTaxId(input.supplierTaxId, checks);
  checkDate(input.invoiceDate, options.today, checks);
  checkAllocationNumber(input, options.thresholds, checks);
  return checks;
}

const isNumber = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value);

const areClose = (a: number, b: number, tolerance: number): boolean =>
  Math.abs(a - b) <= tolerance + 1e-9;

function checkLines(input: CheckInput, options: CheckOptions, checks: ExtractionCheck[]): void {
  const lines = input.lines;
  if (lines.length === 0) {
    if (options.reportNoLines) checks.push({ code: 'no-lines' });
    return;
  }

  lines.forEach((line, i) => {
    const computed = roundAgorot(lineAmount(line));
    if (isNumber(line.lineTotal) && !areClose(computed, line.lineTotal, AMOUNT_TOLERANCE)) {
      checks.push({ code: 'line-mismatch', line: i + 1, computed, printed: line.lineTotal });
    }
  });

  // Rounding can add up per line, so the tolerance grows with the number of lines.
  const tolerance = Math.max(AMOUNT_TOLERANCE, 0.01 * lines.length);
  const lineSum = roundAgorot(lines.reduce((sum, line) => sum + lineAmount(line), 0));

  if (isNumber(input.subtotal)) {
    // Some invoices list prices including VAT; matching the total is fine too.
    const matchesTotal = isNumber(input.total) && areClose(lineSum, input.total, tolerance);
    if (!areClose(lineSum, input.subtotal, tolerance) && !matchesTotal) {
      checks.push({ code: 'lines-vs-subtotal', computed: lineSum, printed: input.subtotal });
    }
  } else if (isNumber(input.total)) {
    const matchesPreVat =
      isNumber(input.vatAmount) && areClose(lineSum, input.total - input.vatAmount, tolerance);
    if (!areClose(lineSum, input.total, tolerance) && !matchesPreVat) {
      checks.push({ code: 'lines-vs-total', computed: lineSum, printed: input.total });
    }
  }
}

function checkTotals(input: CheckInput, checks: ExtractionCheck[]): void {
  const { subtotal, vatAmount, total } = input;
  if (
    isNumber(subtotal) &&
    isNumber(vatAmount) &&
    isNumber(total) &&
    !areClose(subtotal + vatAmount, total, AMOUNT_TOLERANCE)
  ) {
    checks.push({ code: 'totals-mismatch', subtotal, vatAmount, total });
  }
}

/** Amounts but no VAT: summed with VAT 0, and the warning says so. Nothing is derived. */
function checkVatEntered(input: CheckInput, checks: ExtractionCheck[]): void {
  if (!isNumber(input.vatAmount) && (isNumber(input.total) || isNumber(input.subtotal))) {
    checks.push({ code: 'vat-missing' });
  }
}

function checkTaxId(taxId: string | null, checks: ExtractionCheck[]): void {
  if (!taxId?.trim()) return;
  if (!isValidIsraeliTaxId(taxId)) checks.push({ code: 'tax-id-check-digit', taxId });
}

function checkDate(date: string | null, today: string, checks: ExtractionCheck[]): void {
  if (!date) {
    checks.push({ code: 'no-date' });
    return;
  }
  if (date > today) checks.push({ code: 'future-date', date });
  else if (date < yearsBefore(today, MAX_AGE_YEARS)) {
    checks.push({ code: 'old-date', date, years: MAX_AGE_YEARS });
  }
}

/**
 * Spec §5.2a: above the threshold in force on the invoice date, before VAT, an invoice needs an
 * allocation number. A receipt never does. Any non-blank value counts as present, as on the server.
 * The thresholds are in shekels, so an invoice in another currency is never checked; a blank
 * currency is shekels (server: ExtractedDataValidator.CheckAllocationNumber, #74).
 */
function checkAllocationNumber(
  input: CheckInput,
  thresholds: readonly AllocationThreshold[] | null,
  checks: ExtractionCheck[],
): void {
  if (input.documentType === 'Receipt' || input.allocationNumber?.trim()) return;
  const currency = normalizeCurrency(input.currency);
  if (currency !== null && currency !== SHEKEL) return;
  if (!input.invoiceDate || !thresholds) return;
  const threshold = thresholdOn(thresholds, input.invoiceDate);
  if (threshold == null) return;

  const preVat = isNumber(input.subtotal)
    ? input.subtotal
    : isNumber(input.total) && isNumber(input.vatAmount)
      ? roundAgorot(input.total - input.vatAmount)
      : null;
  if (preVat != null && preVat > threshold) {
    checks.push({ code: 'allocation-missing', threshold });
  }
}

const SHEKEL = 'ILS';

/** The shekel's sign and names, upper-cased (as the server's NormalizeCurrency reads them). */
// eslint-disable-next-line local/no-hebrew-text -- data to match against, not text the user sees
const SHEKEL_NAMES = new Set(['₪', 'NIS', 'ש"ח', 'ש״ח', 'שח']);

/**
 * The currency as an upper-case code, or null when it is blank: the shekel's sign and names are
 * ILS, "$" and "€" are USD and EUR; any other value is kept, trimmed and upper-cased. The same
 * rule as the server's ExtractedDataValidator.NormalizeCurrency.
 */
export function normalizeCurrency(value: string | null | undefined): string | null {
  const code = value?.trim().toUpperCase();
  if (!code) return null;
  if (SHEKEL_NAMES.has(code)) return SHEKEL;
  if (code === '$') return 'USD';
  if (code === '€') return 'EUR';
  return code;
}

/** The threshold in force on a date: the last row whose `from` is on or before it; null before the first. */
export function thresholdOn(
  thresholds: readonly AllocationThreshold[],
  date: string,
): number | null {
  let found: number | null = null;
  for (const row of thresholds) {
    if (row.from <= date) found = row.preVatAbove;
  }
  return found;
}

/**
 * Israeli ID / company (ח.פ.) / licensed dealer (ע.מ.) number: up to 9 digits, left-padded with
 * zeros; digits weighted 1,2,1,2…, two-digit products reduced by summing their digits, and the total
 * divisible by 10. Dashes and spaces are ignored. All zeros is not a number.
 */
export function isValidIsraeliTaxId(value: string): boolean {
  const digits = value.replace(/[\s-]/g, '');
  if (digits.length === 0 || digits.length > 9 || !/^\d+$/.test(digits)) return false;
  const padded = digits.padStart(9, '0');
  if (/^0+$/.test(padded)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const product = Number(padded[i]) * (i % 2 === 0 ? 1 : 2);
    sum += product > 9 ? product - 9 : product;
  }
  return sum % 10 === 0;
}

/** "YYYY-MM-DD" minus whole years, as .NET's AddYears: 29 February becomes the 28th. */
export function yearsBefore(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const year = y - years;
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${pad(m)}-${pad(Math.min(d, lastDay))}`;
}
