import { COPY } from '../../../core/copy/he';
import {
  InvoiceDraft,
  draftFromExtracted,
  emptyDraft,
  emptyLine,
  fieldOfServerKey,
  linesTotal,
  sameInvoice,
  toSaveRequest,
  toValidatePayload,
  validateDraft,
} from './invoice-draft';

const errors = COPY.invoice.errors;

const filled = (overrides: Partial<InvoiceDraft> = {}): InvoiceDraft => ({
  ...emptyDraft('2026-12-10'),
  supplierName: ' ספק חדש ',
  supplierTaxId: '51-765432-3',
  invoiceNumber: ' 7 ',
  total: 118,
  ...overrides,
});

describe('invoice drafts', () => {
  it('reads a draft from the server: blanks as empty, the currency upper case', () => {
    const draft = draftFromExtracted({
      uploadedDocumentId: 5,
      supplierName: null,
      currency: 'usd',
      items: [{ name: 'עט', unitPrice: 2, quantity: 3, lineTotal: 6 }],
    });
    expect(draft.supplierName).toBe('');
    expect(draft.currency).toBe('USD');
    expect(draft.lines).toEqual([
      { key: 1, name: 'עט', unitPrice: 2, quantity: 3, categoryId: null, lineTotal: 6 },
    ]);
  });

  it('starts a manual invoice empty, with no lines', () => {
    const draft = emptyDraft('2026-12-16');
    expect(draft.invoiceDate).toBe('2026-12-16');
    expect(draft.lines).toEqual([]);
    expect(draft.currency).toBe('ILS');
  });

  it('sums the lines as unit price × quantity, to agorot', () => {
    const lines = [
      { ...emptyLine(1), unitPrice: 0.1, quantity: 3 },
      { ...emptyLine(2), unitPrice: 10, quantity: 1.5 },
    ];
    expect(linesTotal(lines)).toBe(15.3);
  });

  describe('toSaveRequest', () => {
    it('sends the typed supplier with no supplier chosen, trimmed, ח.פ. as digits', () => {
      const request = toSaveRequest(filled());
      expect(request.supplierId).toBeNull();
      expect(request.supplierName).toBe('ספק חדש');
      expect(request.supplierTaxId).toBe('517654323');
      expect(request.invoiceNumber).toBe('7');
      expect(request.allocationNumber).toBeNull();
    });

    it('sends only the id of a chosen supplier', () => {
      const request = toSaveRequest(filled({ supplierId: 4 }));
      expect(request.supplierId).toBe(4);
      expect(request.supplierName).toBeNull();
      expect(request.supplierTaxId).toBeNull();
    });
  });

  it('builds the approval body with the document id and the printed line amounts', () => {
    const draft = filled({
      lines: [{ key: 1, name: ' עט ', unitPrice: 2, quantity: 3, categoryId: 4, lineTotal: 6 }],
    });
    const payload = toValidatePayload(draft, 9);
    expect(payload.uploadedDocumentId).toBe(9);
    expect(payload.supplierName).toBe('ספק חדש');
    expect(payload.items).toEqual([
      { name: 'עט', unitPrice: 2, quantity: 3, lineTotal: 6, categoryId: 4 },
    ]);
  });

  it('sees no change when only spaces differ', () => {
    expect(sameInvoice(filled(), filled({ invoiceNumber: '7' }))).toBeTrue();
    expect(sameInvoice(filled(), filled({ invoiceNumber: '8' }))).toBeFalse();
  });

  describe('validateDraft', () => {
    it('accepts an invoice with no lines and a total', () => {
      expect(validateDraft(filled())).toEqual({});
      expect(validateDraft(filled({ total: null, subtotal: 100, vatAmount: 18 }))).toEqual({});
    });

    it('needs a total when there are no lines', () => {
      expect(validateDraft(filled({ total: null }))).toEqual({ total: errors.totalNeeded });
    });

    it('needs a supplier, a number and a date', () => {
      expect(
        validateDraft(filled({ supplierName: ' ', invoiceNumber: '', invoiceDate: null })),
      ).toEqual({
        supplier: errors.supplierRequired,
        invoiceNumber: errors.numberRequired,
        invoiceDate: errors.dateRequired,
      });
    });

    it('checks the ח.פ., the currency and the due date', () => {
      expect(validateDraft(filled({ supplierTaxId: '12345678901' })).supplierTaxId).toBe(
        errors.taxIdInvalid,
      );
      expect(validateDraft(filled({ currency: 'SHEKEL' })).currency).toBe(errors.currencyInvalid);
      expect(validateDraft(filled({ dueDate: '2026-12-09' })).dueDate).toBe(errors.dueBeforeDate);
    });

    it('checks each line', () => {
      const line = { ...emptyLine(1), name: 'עט', unitPrice: 2, quantity: 1 };
      expect(validateDraft(filled({ lines: [line] }))).toEqual({});
      expect(validateDraft(filled({ lines: [{ ...line, name: '' }] })).items).toBe(errors.lineName);
      expect(validateDraft(filled({ lines: [{ ...line, unitPrice: null }] })).items).toBe(
        errors.linePrice,
      );
      expect(validateDraft(filled({ lines: [{ ...line, quantity: 0 }] })).items).toBe(
        errors.lineQuantity,
      );
    });
  });

  it("maps the server's field names", () => {
    expect(fieldOfServerKey('InvoiceNumber')).toBe('invoiceNumber');
    expect(fieldOfServerKey('Items')).toBe('items');
    expect(fieldOfServerKey('Nope')).toBeNull();
  });
});
