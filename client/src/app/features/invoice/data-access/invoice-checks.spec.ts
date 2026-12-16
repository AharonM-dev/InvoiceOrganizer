import { ExtractedData } from '../../../shared/data-access/invoices/invoice.model';
import { draftFromExtracted } from './invoice-draft';
import {
  CheckInput,
  CheckOptions,
  isValidIsraeliTaxId,
  normalizeCurrency,
  runChecks,
  thresholdOn,
  yearsBefore,
} from './invoice-checks';

const TODAY = '2026-12-16';
const THRESHOLDS = [
  { from: '2024-05-01', preVatAbove: 25000 },
  { from: '2025-01-01', preVatAbove: 20000 },
  { from: '2026-01-01', preVatAbove: 10000 },
];

const options = (overrides: Partial<CheckOptions> = {}): CheckOptions => ({
  today: TODAY,
  thresholds: THRESHOLDS,
  reportNoLines: true,
  manual: false,
  ...overrides,
});

const input = (overrides: Partial<CheckInput> = {}): CheckInput => ({
  lines: [{ unitPrice: 100, quantity: 2, lineTotal: 200 }],
  subtotal: 200,
  vatAmount: 36,
  total: 236,
  supplierTaxId: '517654323',
  invoiceDate: '2026-12-10',
  documentType: 'TaxInvoice',
  allocationNumber: '',
  currency: null,
  ...overrides,
});

const codes = (i: CheckInput, o = options()) => runChecks(i, o).map((c) => c.code);

/** Drafts the server returned with the Fake extractor, with the checks it reported (R5.0). */
function fromServer(data: Omit<ExtractedData, 'uploadedDocumentId'>): CheckInput {
  const d = draftFromExtracted({ uploadedDocumentId: 1, ...data });
  return {
    lines: d.lines,
    subtotal: d.subtotal,
    vatAmount: d.vatAmount,
    total: d.total,
    supplierTaxId: d.supplierTaxId || null,
    invoiceDate: d.invoiceDate,
    documentType: d.documentType,
    allocationNumber: d.allocationNumber,
    currency: d.currency,
  };
}

describe('runChecks', () => {
  it('reports nothing for a consistent invoice', () => {
    expect(runChecks(input(), options())).toEqual([]);
  });

  describe('as the server does, on the Fake drafts', () => {
    it('clean', () => {
      const draft = fromServer({
        supplierTaxId: '517654323',
        invoiceDate: '2026-12-10',
        subtotal: 393.7,
        vatAmount: 70.87,
        total: 464.57,
        items: [
          { name: 'a', unitPrice: 289, quantity: 1, lineTotal: 289 },
          { name: 'b', unitPrice: 34.9, quantity: 3, lineTotal: 104.7 },
        ],
      });
      expect(runChecks(draft, options())).toEqual([]);
    });

    it('attention: the lines against the subtotal, and the ח.פ.', () => {
      const draft = fromServer({
        supplierTaxId: '999999999',
        invoiceDate: '2026-12-06',
        subtotal: 999.9,
        vatAmount: 179.98,
        total: 1179.88,
        items: [
          { name: 'a', unitPrice: 450, quantity: 2, lineTotal: 900 },
          { name: 'b', unitPrice: 89.9, quantity: 1, lineTotal: 89.9 },
        ],
      });
      expect(runChecks(draft, options())).toEqual([
        { code: 'lines-vs-subtotal', computed: 989.9, printed: 999.9 },
        { code: 'tax-id-check-digit', taxId: '999999999' },
      ]);
    });
  });

  describe('lines', () => {
    it('reports no lines only when asked to (a draft as read)', () => {
      expect(codes(input({ lines: [] }))).toEqual(['no-lines']);
      expect(codes(input({ lines: [] }), options({ reportNoLines: false }))).toEqual([]);
    });

    it('flags a line whose printed amount differs by more than 0.05', () => {
      expect(codes(input({ lines: [{ unitPrice: 100, quantity: 2, lineTotal: 200.05 }] }))).toEqual(
        [],
      );
      expect(
        runChecks(
          input({ lines: [{ unitPrice: 100, quantity: 2, lineTotal: 200.06 }] }),
          options(),
        ),
      ).toContain(jasmine.objectContaining({ code: 'line-mismatch', line: 1, computed: 200 }));
    });

    it('accepts lines that add up to the total (prices including VAT)', () => {
      expect(codes(input({ lines: [{ unitPrice: 236, quantity: 1, lineTotal: null }] }))).toEqual(
        [],
      );
    });

    it('compares with the total less VAT when there is no subtotal', () => {
      expect(codes(input({ subtotal: null }))).toEqual([]);
      expect(codes(input({ subtotal: null, vatAmount: null }))).toEqual(['lines-vs-total']);
    });

    it('widens the tolerance with the number of lines', () => {
      const lines = Array.from({ length: 10 }, () => ({
        unitPrice: 20,
        quantity: 1,
        lineTotal: 20,
      }));
      expect(codes(input({ lines, subtotal: 200.1, total: 236.1 }))).toEqual([]);
      expect(codes(input({ lines, subtotal: 200.11, total: 236.11 }))).toEqual([
        'lines-vs-subtotal',
      ]);
    });
  });

  it('flags totals that do not add up', () => {
    expect(codes(input({ total: 236.05 }))).toEqual([]);
    expect(codes(input({ total: 240, lines: [] }), options({ reportNoLines: false }))).toEqual([
      'totals-mismatch',
    ]);
  });

  it('says a manual entry with only a total counts its VAT as 0 (D-30 B1)', () => {
    const totalOnly = input({ subtotal: null, vatAmount: null, total: 234, lines: [] });
    const manual = options({ reportNoLines: false, manual: true });
    expect(codes(totalOnly, manual)).toEqual(['vat-missing']);
    // As read, never; and a VAT of 0 typed on purpose is entered.
    expect(codes(totalOnly, options({ reportNoLines: false }))).toEqual([]);
    expect(codes({ ...totalOnly, vatAmount: 0 }, manual)).toEqual([]);
  });

  it('checks the ח.פ. only when there is one', () => {
    expect(codes(input({ supplierTaxId: null }))).toEqual([]);
    expect(codes(input({ supplierTaxId: '123456789' }))).toEqual(['tax-id-check-digit']);
  });

  it('flags a missing, future or very old date', () => {
    expect(codes(input({ invoiceDate: null }))).toEqual(['no-date']);
    expect(codes(input({ invoiceDate: '2026-12-17' }))).toEqual(['future-date']);
    expect(codes(input({ invoiceDate: TODAY }))).toEqual([]);
    expect(codes(input({ invoiceDate: '2019-12-16' }))).toEqual([]);
    expect(codes(input({ invoiceDate: '2019-12-15' }))).toEqual(['old-date']);
  });

  describe('allocation number (spec §5.2a)', () => {
    const big = (preVat: number, more: Partial<CheckInput> = {}) =>
      input({
        lines: [{ unitPrice: preVat, quantity: 1, lineTotal: preVat }],
        subtotal: preVat,
        vatAmount: 0,
        total: preVat,
        ...more,
      });

    it('is needed above the threshold, not at it', () => {
      expect(codes(big(10000))).toEqual([]);
      expect(runChecks(big(10000.01), options())).toEqual([
        { code: 'allocation-missing', threshold: 10000 },
      ]);
    });

    it('uses the threshold in force on the invoice date', () => {
      expect(codes(big(15000, { invoiceDate: '2025-06-01' }))).toEqual([]);
      expect(codes(big(20000.01, { invoiceDate: '2025-06-01' }))).toEqual(['allocation-missing']);
    });

    it('takes total less VAT when there is no subtotal', () => {
      expect(
        codes(
          big(10000.01, { subtotal: null, vatAmount: 1800, total: 11800.01, lines: [] }),
          options({ reportNoLines: false }),
        ),
      ).toEqual(['allocation-missing']);
    });

    it('is not needed for a receipt, when one is entered, or without the schedule', () => {
      expect(codes(big(50000, { documentType: 'Receipt' }))).toEqual([]);
      expect(codes(big(50000, { allocationNumber: ' 1 ' }))).toEqual([]);
      expect(codes(big(50000), options({ thresholds: null }))).toEqual([]);
      // Before the first row of the schedule.
      expect(codes(big(50000, { invoiceDate: '2024-01-01' }))).toEqual([]);
    });

    it('checks shekels or a blank currency only (server #74)', () => {
      for (const currency of [
        null,
        '',
        ' ',
        'ILS',
        ' ils ',
        '₪',
        'NIS',
        'nis',
        'ש"ח',
        'ש״ח',
        'שח',
      ]) {
        expect(codes(big(10000.01, { currency })))
          .withContext(String(currency))
          .toEqual(['allocation-missing']);
      }
      for (const currency of ['USD', '$', '€', 'eur', 'GBP']) {
        expect(codes(big(50000, { currency })))
          .withContext(currency)
          .toEqual([]);
      }
    });
  });

  describe('normalizeCurrency', () => {
    it('reads the shekel, dollar and euro signs and names, in any case', () => {
      expect(normalizeCurrency(' ₪ ')).toBe('ILS');
      expect(normalizeCurrency('nis')).toBe('ILS');
      expect(normalizeCurrency('$')).toBe('USD');
      expect(normalizeCurrency('€')).toBe('EUR');
      expect(normalizeCurrency(' gbp ')).toBe('GBP');
      expect(normalizeCurrency('  ')).toBeNull();
      expect(normalizeCurrency(null)).toBeNull();
    });
  });
});

describe('thresholdOn', () => {
  it('is the last row on or before the date, or null before the first', () => {
    expect(thresholdOn(THRESHOLDS, '2024-04-30')).toBeNull();
    expect(thresholdOn(THRESHOLDS, '2024-05-01')).toBe(25000);
    expect(thresholdOn(THRESHOLDS, '2025-12-31')).toBe(20000);
    expect(thresholdOn(THRESHOLDS, '2026-01-01')).toBe(10000);
  });
});

describe('isValidIsraeliTaxId', () => {
  it('accepts valid numbers, padded and with dashes', () => {
    expect(isValidIsraeliTaxId('517654323')).toBeTrue();
    expect(isValidIsraeliTaxId('51-765432-3')).toBeTrue();
    expect(isValidIsraeliTaxId('18')).toBeTrue();
  });

  it('rejects a wrong check digit, letters, too long, or all zeros', () => {
    expect(isValidIsraeliTaxId('999999999')).toBeFalse();
    expect(isValidIsraeliTaxId('51765432a')).toBeFalse();
    expect(isValidIsraeliTaxId('5176543230')).toBeFalse();
    expect(isValidIsraeliTaxId('000000000')).toBeFalse();
  });
});

describe('yearsBefore', () => {
  it('moves 29 February to the 28th, as .NET does', () => {
    expect(yearsBefore('2028-02-29', 7)).toBe('2021-02-28');
    expect(yearsBefore('2026-12-16', 7)).toBe('2019-12-16');
  });
});
