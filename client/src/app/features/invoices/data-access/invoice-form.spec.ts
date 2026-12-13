import { InvoiceDetailDto } from '../../../shared/data-access/invoices/invoice.model';
import {
  InvoiceForm,
  emptyInvoiceForm,
  invoiceFormFromDetail,
  linesTotal,
  toSaveInvoiceRequest,
  validateInvoiceForm,
} from './invoice-form';

function validForm(patch: Partial<InvoiceForm> = {}): InvoiceForm {
  return {
    ...emptyInvoiceForm('2026-12-09'),
    supplierId: 3,
    invoiceNumber: 'INV-1',
    lines: [{ key: 1, name: 'נייר', unitPrice: 22.5, quantity: 2.5, categoryId: 7 }],
    ...patch,
  };
}

describe('invoice form', () => {
  it('starts a manual invoice today, in ILS, with one empty line', () => {
    const form = emptyInvoiceForm('2026-12-09');

    expect(form.invoiceDate).toBe('2026-12-09');
    expect(form.currency).toBe('ILS');
    expect(form.isPaid).toBeFalse();
    expect(form.lines.length).toBe(1);
  });

  it('sums unit price × quantity, with decimal quantities', () => {
    expect(linesTotal(validForm().lines)).toBe(56.25);
  });

  it('accepts a valid form', () => {
    expect(validateInvoiceForm(validForm())).toBeNull();
  });

  it('requires the supplier, number and date', () => {
    expect(validateInvoiceForm(validForm({ supplierId: null }))).toContain('ספק');
    expect(validateInvoiceForm(validForm({ invoiceNumber: '  ' }))).toContain('מספר חשבונית');
    expect(validateInvoiceForm(validForm({ invoiceDate: null }))).toContain('תאריך');
  });

  it('rejects a due date before the invoice date and a bad currency code', () => {
    expect(validateInvoiceForm(validForm({ dueDate: '2026-12-01' }))).toContain('תאריך התשלום');
    expect(validateInvoiceForm(validForm({ dueDate: '2026-12-09' }))).toBeNull();
    expect(validateInvoiceForm(validForm({ currency: 'שקל' }))).toContain('מטבע');
  });

  it('requires a positive quantity and a unit price on every line', () => {
    const line = validForm().lines[0];

    expect(validateInvoiceForm(validForm({ lines: [{ ...line, quantity: 0 }] }))).toContain('כמות');
    expect(validateInvoiceForm(validForm({ lines: [{ ...line, unitPrice: null }] }))).toContain(
      'מחיר',
    );
    expect(validateInvoiceForm(validForm({ lines: [] }))).toContain('לפחות פריט אחד');
  });

  it('lets a line without a category use the invoice default category', () => {
    const lines = [{ ...validForm().lines[0], categoryId: null }];

    expect(validateInvoiceForm(validForm({ lines }))).toContain('קטגוריה');
    expect(validateInvoiceForm(validForm({ lines, categoryId: 7 }))).toBeNull();
  });

  it('builds a trimmed request with empty optional fields as null', () => {
    const request = toSaveInvoiceRequest(
      validForm({
        invoiceNumber: ' INV-1 ',
        currency: 'usd',
        allocationNumber: '  ',
        dueDate: '',
        lines: [{ key: 9, name: ' נייר ', unitPrice: 22.5, quantity: 2.5, categoryId: null }],
      }),
    );

    expect(request.invoiceNumber).toBe('INV-1');
    expect(request.currency).toBe('USD');
    expect(request.allocationNumber).toBeNull();
    expect(request.dueDate).toBeNull();
    expect(request.subtotal).toBeNull();
    expect(request.items).toEqual([
      { name: 'נייר', unitPrice: 22.5, quantity: 2.5, categoryId: null },
    ]);
  });

  it('loads a saved invoice into the edit form', () => {
    const detail: InvoiceDetailDto = {
      id: 13,
      invoiceNumber: 'A-7',
      invoiceDate: '2026-11-02',
      status: 'Approved',
      documentType: 'TaxInvoice',
      supplierId: 4,
      supplierName: 'ספק',
      categoryId: 2,
      itemsTotal: 100,
      subtotal: 100,
      vatAmount: 18,
      total: 118,
      currency: 'ILS',
      allocationNumber: '123456789',
      dueDate: '2026-12-02',
      isPaid: true,
      hasFile: true,
      uploadedDocumentId: 5,
      items: [{ id: 40, name: 'שירות', unitPrice: 50, quantity: 2, categoryId: null }],
    };

    const form = invoiceFormFromDetail(detail);

    expect(form.lines).toEqual([
      { key: 1, name: 'שירות', unitPrice: 50, quantity: 2, categoryId: null },
    ]);
    expect(toSaveInvoiceRequest(form)).toEqual(
      jasmine.objectContaining({
        supplierId: 4,
        documentType: 'TaxInvoice',
        categoryId: 2,
        total: 118,
        allocationNumber: '123456789',
        isPaid: true,
      }),
    );
  });
});
