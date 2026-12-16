import { COPY } from '../../../core/copy/he';
import { describeCheck, describeChecks, formatDate, formatMoney } from './check-messages';

const ILS = { currency: 'ILS', manual: false };

describe('check messages', () => {
  it('words every check and anchors it to its field', () => {
    const warnings = describeChecks(
      [
        { code: 'no-lines' },
        { code: 'line-mismatch', line: 2, computed: 20, printed: 25 },
        { code: 'lines-vs-subtotal', computed: 989.9, printed: 999.9 },
        { code: 'lines-vs-total', computed: 10, printed: 12 },
        { code: 'totals-mismatch', subtotal: 100, vatAmount: 18, total: 120 },
        { code: 'tax-id-check-digit', taxId: '999999999' },
        { code: 'no-date' },
        { code: 'future-date', date: '2026-12-20' },
        { code: 'old-date', date: '2018-01-01', years: 7 },
        { code: 'allocation-missing', threshold: 10000 },
        { code: 'vat-missing' },
        { code: 'duplicate-invoice', invoiceId: 42 },
      ],
      ILS,
    );
    expect(warnings.map((w) => w.anchor)).toEqual([
      'items',
      'line',
      'itemsSum',
      'itemsSum',
      'total',
      'supplier',
      'invoiceDate',
      'invoiceDate',
      'invoiceDate',
      'allocationNumber',
      'vatAmount',
      'invoiceNumber',
    ]);
    expect(warnings[1].line).toBe(2);
    expect(warnings[11].invoiceId).toBe(42);
    expect(warnings[2].focus).toBe('subtotal');
    expect(warnings[3].focus).toBe('total');
    for (const warning of warnings) {
      expect(warning.text).toBeTruthy();
      expect(warning.inline).toBeTruthy();
    }
  });

  it('puts the amounts and dates in the words', () => {
    const sum = describeCheck({ code: 'lines-vs-subtotal', computed: 989.9, printed: 999.9 }, ILS);
    expect(sum.text).toContain('₪989.90');
    expect(sum.text).toContain('₪999.90');
    expect(describeCheck({ code: 'future-date', date: '2026-12-20' }, ILS).text).toContain(
      '20/12/2026',
    );
  });

  it('uses the agreed ח.פ. wording', () => {
    expect(describeCheck({ code: 'tax-id-check-digit' }, ILS).text).toBe(
      COPY.checks['tax-id-check-digit'],
    );
    expect(COPY.checks['tax-id-check-digit']).toContain(
      'מספר ח.פ. לא עובר את בדיקת התקינות. כדאי להשוות לחשבונית',
    );
  });

  it('says "not found" for a document and "not entered" by hand, and that it can be approved', () => {
    const check = { code: 'allocation-missing' as const, threshold: 10000 };
    const read = describeCheck(check, ILS);
    const manual = describeCheck(check, { currency: 'ILS', manual: true });
    expect(read.inline).toContain(COPY.checks.allocation.notFound);
    expect(read.inline).toContain(COPY.checks.allocation.canApprove);
    expect(manual.inline).toContain(COPY.checks.allocation.notEntered);
    expect(read.text).toContain('₪10,000.00');
  });

  it('formats money in the currency, and an unknown code after the number', () => {
    expect(formatMoney(1234.5, 'ILS')).toBe('₪1,234.50');
    expect(formatMoney(-3, 'usd')).toBe('−$3.00');
    expect(formatMoney(1, 'ZZZZ')).toBe('1.00 ZZZZ');
  });

  it('formats dates as printed on an invoice', () => {
    expect(formatDate('2026-11-28')).toBe('28/11/2026');
    expect(formatDate(undefined)).toBe('');
  });
});
