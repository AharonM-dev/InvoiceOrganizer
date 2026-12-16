import { formatDmy, formatIls, formatMoney, isYmd, periodLabel } from './dates-and-money';

describe('dates-and-money', () => {
  // Moved with the functions from features/period/data-access/period-format.spec.ts.
  it('names a one-month period in full and a two-month one short', () => {
    expect(periodLabel('2026-10-01', '2026-10-31')).toBe('אוקטובר 2026');
    expect(periodLabel('2026-11-01', '2026-12-31')).toBe('נוב–דצמ 2026');
    expect(periodLabel('2026-12-01', '2027-01-31')).toBe('דצמ 2026–ינו 2027');
  });

  it('accepts only real yyyy-MM-dd dates (the ?period= parameter)', () => {
    expect(isYmd('2026-10-01')).toBeTrue();
    expect(isYmd('2026-02-30')).toBeFalse();
    expect(isYmd('2026-10-1')).toBeFalse();
    expect(isYmd('october')).toBeFalse();
    expect(isYmd('')).toBeFalse();
    expect(isYmd(null)).toBeFalse();
  });

  it('formats shekels, never "-₪0.00"', () => {
    expect(formatIls(1234567.89)).toBe('₪1,234,567.89');
    expect(formatIls(-0)).toBe('₪0.00');
    expect(formatIls(-0.001)).toBe('₪0.00');
  });

  // New for the invoices list.
  it('formatDmy writes a date as dd/MM/yyyy', () => {
    expect(formatDmy('2026-12-06')).toBe('06/12/2026');
    expect(formatDmy('2026-01-31')).toBe('31/01/2026');
  });

  it('formatMoney shows ₪ for ILS or no currency, and a foreign invoice in its own', () => {
    expect(formatMoney(450, 'ILS')).toBe('₪450.00');
    expect(formatMoney(1234.5, '')).toBe('₪1,234.50');
    expect(formatMoney(1234.5, 'usd')).toBe('$1,234.50');
    expect(formatMoney(-12, 'ILS')).toBe('−₪12.00');
  });

  it('formatMoney falls back to the number and the code for an unknown currency', () => {
    expect(formatMoney(10, 'X1')).toBe('10.00 X1');
  });
});
