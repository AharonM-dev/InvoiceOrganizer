import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { marksAgainstDraft, marksFromSources, normalizeTaxId } from './field-marks';
import { InvoiceDraft, emptyDraft } from './invoice-draft';

const SUPPLIERS: Supplier[] = [
  { id: 1, name: 'ספק לדוגמה בע"מ', taxId: '517654323' },
  { id: 2, name: 'ספק אחר', taxId: null },
];

const read = (overrides: Partial<InvoiceDraft> = {}): InvoiceDraft => ({
  ...emptyDraft(null),
  supplierName: 'ספק לדוגמה בע"מ',
  supplierTaxId: '517654323',
  invoiceNumber: 'INV-1',
  invoiceDate: '2026-12-10',
  subtotal: 100,
  vatAmount: 18,
  total: 118,
  lines: [
    { key: 1, name: 'עט', unitPrice: 10, quantity: 2, categoryId: null, lineTotal: 20 },
    { key: 2, name: 'דף', unitPrice: 80, quantity: 1, categoryId: null, lineTotal: 80 },
  ],
  ...overrides,
});

describe('marksAgainstDraft (FieldSources.cs)', () => {
  it('marks what was read as from the document, and blank fields as none', () => {
    const marks = marksAgainstDraft(read(), read(), SUPPLIERS);
    expect(marks.invoiceNumber).toBe('document');
    expect(marks.total).toBe('document');
    expect(marks.items).toBe('document');
    expect(marks.allocationNumber).toBe('none');
    expect(marks.dueDate).toBe('none');
    // Nothing read means the default, so the default is no edit.
    expect(marks.currency).toBe('document');
  });

  it('marks an edit, and goes back to "from the document" when it is undone', () => {
    const loaded = read();
    expect(
      marksAgainstDraft(read({ invoiceNumber: 'INV-2' }), loaded, SUPPLIERS).invoiceNumber,
    ).toBe('edited');
    expect(
      marksAgainstDraft(read({ invoiceNumber: ' INV-1 ' }), loaded, SUPPLIERS).invoiceNumber,
    ).toBe('document');
  });

  it('treats amounts within 0.01 as the same', () => {
    const loaded = read();
    expect(marksAgainstDraft(read({ total: 118.01 }), loaded, SUPPLIERS).total).toBe('document');
    expect(marksAgainstDraft(read({ total: 118.02 }), loaded, SUPPLIERS).total).toBe('edited');
    expect(marksAgainstDraft(read({ total: null }), loaded, SUPPLIERS).total).toBe('edited');
  });

  it('compares the lines in any order, by name, price and quantity, not the category', () => {
    const loaded = read();
    const [a, b] = loaded.lines;
    expect(marksAgainstDraft(read({ lines: [b, a] }), loaded, SUPPLIERS).items).toBe('document');
    expect(
      marksAgainstDraft(read({ lines: [{ ...a, categoryId: 3 }, b] }), loaded, SUPPLIERS).items,
    ).toBe('document');
    expect(
      marksAgainstDraft(read({ lines: [{ ...a, quantity: 3 }, b] }), loaded, SUPPLIERS).items,
    ).toBe('edited');
    expect(marksAgainstDraft(read({ lines: [a] }), loaded, SUPPLIERS).items).toBe('edited');
  });

  describe('supplier', () => {
    it('is from the document when the matched supplier is kept', () => {
      const loaded = read({ supplierId: 2 });
      expect(marksAgainstDraft(loaded, loaded, SUPPLIERS).supplier).toBe('document');
    });

    it('compares a chosen supplier by ח.פ., then by name', () => {
      expect(marksAgainstDraft(read({ supplierId: 1 }), read(), SUPPLIERS).supplier).toBe(
        'document',
      );
      const noTaxId = read({ supplierTaxId: '' });
      expect(marksAgainstDraft(read({ supplierId: 1 }), noTaxId, SUPPLIERS).supplier).toBe(
        'document',
      );
      expect(marksAgainstDraft(read({ supplierId: 2 }), noTaxId, SUPPLIERS).supplier).toBe(
        'edited',
      );
    });

    it('compares a typed supplier by its ח.פ. or its name, ignoring case', () => {
      const loaded = read({ supplierName: 'Acme', supplierTaxId: '' });
      expect(
        marksAgainstDraft(read({ supplierName: 'ACME', supplierTaxId: '' }), loaded, SUPPLIERS)
          .supplier,
      ).toBe('document');
      expect(
        marksAgainstDraft(read({ supplierTaxId: '51-7654323' }), read(), SUPPLIERS).supplier,
      ).toBe('document');
    });

    it('is none when nothing was read and nothing is chosen', () => {
      const blank = emptyDraft(null);
      expect(marksAgainstDraft(blank, blank, SUPPLIERS).supplier).toBe('none');
    });
  });
});

describe('marksFromSources', () => {
  it('shows the saved marks, and none for an invoice entered by hand', () => {
    expect(marksFromSources(null)).toEqual({});
    expect(marksFromSources({ ...marksAgainstDraft(read(), read(), SUPPLIERS) }).total).toBe(
      'document',
    );
  });
});

describe('normalizeTaxId', () => {
  it('keeps digits, pads to 9, and drops a malformed one', () => {
    expect(normalizeTaxId('51-765 432')).toBe('051765432');
    expect(normalizeTaxId('')).toBeNull();
    expect(normalizeTaxId('12a')).toBeNull();
    expect(normalizeTaxId('1234567890')).toBeNull();
  });
});
