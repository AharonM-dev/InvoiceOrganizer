import { ExtractedItemDto } from '../../../shared/data-access/invoices/invoice.model';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { EditorKind, InvoiceEditor, sharedLineCategory } from './invoice-editor';
import { InvoiceDraft, draftFromExtracted, emptyDraft } from './invoice-draft';

const TODAY = '2026-12-16';

const line = (categoryId: number | null): ExtractedItemDto => ({
  name: 'פריט',
  unitPrice: 10,
  quantity: 1,
  lineTotal: 10,
  categoryId,
});

function editor(
  data: Partial<Parameters<typeof draftFromExtracted>[0]> = {},
  suppliers: Supplier[] = [],
  kind: EditorKind = 'draft',
): InvoiceEditor {
  const draft = draftFromExtracted({
    uploadedDocumentId: 1,
    invoiceNumber: '1',
    invoiceDate: '2026-12-10',
    total: 10,
    items: [],
    ...data,
  });
  const ed = new InvoiceEditor(kind, draft, TODAY);
  ed.suppliers.set(suppliers);
  return ed;
}

const keys = (ed: InvoiceEditor) => ed.draft().lines.map((l) => l.key);
const category = (ed: InvoiceEditor) => ed.draft().categoryId;

describe('sharedLineCategory', () => {
  it('returns the category when every line has the same one', () => {
    expect(sharedLineCategory([{ categoryId: 3 }, { categoryId: 3 }])).toBe(3);
  });

  it('returns null when the lines differ, a line has none, or there are no lines', () => {
    expect(sharedLineCategory([{ categoryId: 3 }, { categoryId: 4 }])).toBeNull();
    expect(sharedLineCategory([{ categoryId: 3 }, { categoryId: null }])).toBeNull();
    expect(sharedLineCategory([])).toBeNull();
  });
});

describe('InvoiceEditor: invoice category prefilled from the lines (D-5)', () => {
  it('prefills it when every line has the same category, and empties it when they differ', () => {
    const ed = editor({ items: [line(null), line(null)] });
    const [first, second] = keys(ed);
    expect(category(ed)).toBeNull();

    ed.updateLine(first, { categoryId: 3 });
    expect(category(ed)).toBeNull(); // one line still has none

    ed.updateLine(second, { categoryId: 3 });
    expect(category(ed)).toBe(3);

    ed.updateLine(second, { categoryId: 4 });
    expect(category(ed)).toBeNull(); // mixed

    ed.removeLine(second);
    expect(category(ed)).toBe(3);

    ed.addLine();
    expect(category(ed)).toBeNull(); // the new line has none
  });

  it('prefills it on load when the read lines share one category, as part of the loaded invoice', () => {
    const ed = editor({ items: [line(5), line(5)] });
    expect(category(ed)).toBe(5);
    expect(ed.changed()).toBeFalse();
  });

  it('leaves it empty on load when the read lines differ', () => {
    expect(category(editor({ items: [line(5), line(6)] }))).toBeNull();
  });

  it('never replaces a category the server already filled', () => {
    const ed = editor({ categoryId: 9, items: [line(null)] });
    ed.updateLine(keys(ed)[0], { categoryId: 3 });
    expect(category(ed)).toBe(9);
  });

  it("keeps the user's own choice, or their clearing it, as the lines change", () => {
    const ed = editor({ items: [line(null), line(null)] });
    const [first, second] = keys(ed);
    ed.updateLine(first, { categoryId: 3 });
    ed.updateLine(second, { categoryId: 3 });

    ed.patch({ categoryId: null }); // the user clears the prefill
    ed.updateLine(second, { categoryId: 3 });
    expect(category(ed)).toBeNull();

    ed.patch({ categoryId: 7 }); // the user picks another one
    ed.updateLine(first, { categoryId: 4 });
    expect(category(ed)).toBe(7);
  });

  it('does not stop prefilling when another invoice field changes', () => {
    const ed = editor({ items: [line(null)] });
    ed.patch({ total: 118 });
    ed.updateLine(keys(ed)[0], { categoryId: 3 });
    expect(category(ed)).toBe(3);
  });

  it('never prefills a saved invoice', () => {
    const ed = editor({ items: [line(null)] }, [], 'saved');
    ed.updateLine(keys(ed)[0], { categoryId: 3 });
    expect(category(ed)).toBeNull();
  });
});

describe('InvoiceEditor: on supplier change (D-10)', () => {
  const supplier = (id: number, defaultCategoryId: number | null): Supplier => ({
    id,
    name: `ספק ${id}`,
    taxId: null,
    defaultCategoryId,
  });
  // The draft arrives with the matched supplier (1) and its default category (9).
  const matched = { supplierId: 1, categoryId: 9, items: [line(null), line(4)] };
  const list = [supplier(1, 9), supplier(2, 6), supplier(3, null)];

  it("sets the invoice category to the new supplier's default", () => {
    const ed = editor(matched, list);
    ed.selectSupplier(2);
    expect(ed.draft().supplierId).toBe(2);
    expect(category(ed)).toBe(6);
  });

  it('empties it when the new supplier has no default', () => {
    const ed = editor(matched, list);
    ed.selectSupplier(3);
    expect(category(ed)).toBeNull();
  });

  it("replaces the user's own choice too", () => {
    const ed = editor(matched, list);
    ed.patch({ categoryId: 7 });
    ed.selectSupplier(2);
    expect(category(ed)).toBe(6);
  });

  it('keeps the category when the same supplier is picked again', () => {
    const ed = editor(matched, list);
    ed.selectSupplier(1);
    expect(category(ed)).toBe(9);
  });

  it('prefills from the lines again when the new supplier has no default', () => {
    const ed = editor({ ...matched, items: [line(4), line(4)] }, list);
    expect(category(ed)).toBe(9); // the server's category, not the lines'
    ed.selectSupplier(3);
    expect(category(ed)).toBe(4);
  });

  describe('switching to a new supplier, saved with the approval (D-8)', () => {
    it('empties a category from the previous supplier: a new one has no default', () => {
      const ed = editor(matched, list);
      ed.selectSupplier(null);
      expect(ed.newSupplier()).toBeFalse(); // no name typed yet
      expect(category(ed)).toBeNull();
    });

    it('also empties a default applied by an earlier supplier change', () => {
      const ed = editor(matched, list);
      ed.selectSupplier(2);
      ed.selectSupplier(null);
      expect(category(ed)).toBeNull();
    });

    it('keeps the category the user picked', () => {
      const ed = editor(matched, list);
      ed.patch({ categoryId: 7 });
      ed.selectSupplier(null);
      expect(category(ed)).toBe(7);
    });

    it("prefills the lines' shared category instead", () => {
      const ed = editor({ ...matched, items: [line(4), line(4)] }, list);
      ed.selectSupplier(null);
      expect(category(ed)).toBe(4);
    });
  });
});

describe('InvoiceEditor: checks, marks and changes', () => {
  it('re-checks as the user types', () => {
    const ed = editor({ subtotal: 100, vatAmount: 18, total: 120 });
    expect(ed.checks().map((c) => c.code)).toEqual(['no-lines', 'totals-mismatch']);
    ed.patch({ total: 118 });
    expect(ed.checks().map((c) => c.code)).toEqual(['no-lines']);
  });

  it('reports no lines only for a draft as read', () => {
    const blank: InvoiceDraft = { ...emptyDraft(TODAY), total: 10 };
    const codes = (ed: InvoiceEditor) => ed.checks().map((c) => c.code);
    expect(codes(new InvoiceEditor('new', blank, TODAY))).not.toContain('no-lines');
    expect(codes(new InvoiceEditor('fill', blank, TODAY))).not.toContain('no-lines');
  });

  it('checks the allocation number once the schedule arrives, worded for manual entry', () => {
    const blank: InvoiceDraft = {
      ...emptyDraft(TODAY),
      subtotal: 20000,
      vatAmount: 0,
      total: 20000,
    };
    const ed = new InvoiceEditor('new', blank, TODAY);
    expect(ed.warnings()).toEqual([]);
    ed.thresholds.set([{ from: '2026-01-01', preVatAbove: 10000 }]);
    expect(ed.warnings().map((w) => w.code)).toEqual(['allocation-missing']);
    expect(ed.manual()).toBeTrue();
  });

  it('marks an edited field, and "from the document" again once undone', () => {
    const ed = editor({ invoiceNumber: 'A1' });
    expect(ed.mark('invoiceNumber')).toBe('document');
    ed.patch({ invoiceNumber: 'A2' });
    expect(ed.mark('invoiceNumber')).toBe('edited');
    ed.patch({ invoiceNumber: 'A1' });
    expect(ed.mark('invoiceNumber')).toBe('document');
    expect(ed.mark('allocationNumber')).toBeNull();
  });

  it("shows a saved invoice's marks from the server, none when entered by hand", () => {
    const ed = editor({}, [], 'saved');
    expect(ed.mark('total')).toBeNull();
    ed.fieldSources.set({
      supplier: 'document',
      invoiceNumber: 'document',
      invoiceDate: 'document',
      documentType: 'none',
      subtotal: 'none',
      vatAmount: 'none',
      total: 'edited',
      allocationNumber: 'none',
      currency: 'document',
      dueDate: 'none',
      items: 'none',
    });
    expect(ed.mark('total')).toBe('edited');
    expect(ed.mark('subtotal')).toBeNull();
  });

  it('knows when something changed, and forgets it after a save', () => {
    const ed = editor({}, [], 'saved');
    expect(ed.changed()).toBeFalse();
    ed.patch({ invoiceNumber: '2' });
    expect(ed.changed()).toBeTrue();
    ed.patch({ invoiceNumber: ' 1 ' });
    expect(ed.changed()).toBeFalse();

    ed.patch({ invoiceNumber: '2' });
    ed.markSaved(ed.draft(), null);
    expect(ed.changed()).toBeFalse();
  });

  it('gives new lines keys that never repeat', () => {
    const ed = editor({ items: [line(null)] });
    const a = ed.addLine();
    ed.removeLine(a);
    expect(ed.addLine()).not.toBe(a);
  });

  it('shows a new supplier when no supplier is chosen and a name is typed', () => {
    const ed = editor({ supplierName: 'ספק חדש' });
    expect(ed.newSupplier()).toBeTrue();
    ed.patch({ supplierName: ' ' });
    expect(ed.newSupplier()).toBeFalse();
  });
});

describe('InvoiceEditor: the duplicate check (D-30 A1)', () => {
  it('asks with a supplier from the list and a trimmed number, and never without either', () => {
    const ed = editor({ supplierId: 7, invoiceNumber: ' DEMO-1001 ' });
    expect(ed.duplicateQuery()).toEqual({ supplierId: 7, invoiceNumber: 'DEMO-1001' });
    ed.patch({ invoiceNumber: '  ' });
    expect(ed.duplicateQuery()).toBeNull();
    expect(editor({ supplierId: null, invoiceNumber: 'DEMO-1001' }).duplicateQuery()).toBeNull();
  });

  it('warns after the other checks while the answer is for the supplier and number on screen', () => {
    const ed = editor({ supplierId: 7, invoiceNumber: 'DEMO-1001' });
    ed.duplicate.set({ query: { supplierId: 7, invoiceNumber: 'DEMO-1001' }, invoiceId: 42 });
    expect(ed.checks().at(-1)).toEqual({ code: 'duplicate-invoice', invoiceId: 42 });

    // Editing the number clears it at once, before the server answers again.
    ed.patch({ invoiceNumber: 'DEMO-1002' });
    expect(ed.checks().map((c) => c.code)).not.toContain('duplicate-invoice');
  });
});
