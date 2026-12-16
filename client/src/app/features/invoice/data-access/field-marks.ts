import { FieldSource, FieldSources } from '../../../shared/data-access/invoices/invoice.model';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { DEFAULT_CURRENCY, DraftLine, InvoiceDraft } from './invoice-draft';

/** The fields that carry a mark: those extraction can fill (no category, no "paid"). */
export type MarkedField = keyof FieldSources;

export type FieldMarks = Partial<Record<MarkedField, FieldSource>>;

/** Amounts closer than this are the same (FieldSources.AmountTolerance). */
export const MARK_TOLERANCE = 0.01;

/**
 * "שמורה": the marks the server worked out on save. A hand-entered invoice has none (null), so it
 * shows no marks.
 */
export function marksFromSources(sources: FieldSources | null | undefined): FieldMarks {
  return sources ? { ...sources } : {};
}

/**
 * "לבדיקה": each field against the draft as it was loaded, by the server's rule (FieldSources.cs),
 * so the mark shown now is the one the invoice will be saved with: text trimmed, blank as none,
 * amounts within ±0.01, the currency normalised, the supplier by id, then ח.פ., then name, and the
 * lines in any order. `suppliers` gives a chosen supplier's ח.פ. and name. Pure.
 */
export function marksAgainstDraft(
  current: InvoiceDraft,
  loaded: InvoiceDraft,
  suppliers: readonly Supplier[],
): Record<MarkedField, FieldSource> {
  return {
    supplier: supplierSource(current, loaded, suppliers),
    invoiceNumber: ofText(current.invoiceNumber, loaded.invoiceNumber),
    invoiceDate: ofValue(current.invoiceDate, loaded.invoiceDate),
    documentType: ofValue(current.documentType, loaded.documentType),
    subtotal: ofAmount(current.subtotal, loaded.subtotal),
    vatAmount: ofAmount(current.vatAmount, loaded.vatAmount),
    total: ofAmount(current.total, loaded.total),
    allocationNumber: ofText(current.allocationNumber, loaded.allocationNumber),
    // A blank currency is saved as the default, so the default where none was read is no edit.
    currency: ofValue(currency(current.currency), currency(loaded.currency)),
    dueDate: ofValue(current.dueDate, loaded.dueDate),
    items: linesSource(current.lines, loaded.lines),
  };
}

const text = (value: string | null | undefined): string | null => value?.trim() || null;

const currency = (value: string | null | undefined): string =>
  text(value)?.toUpperCase() ?? DEFAULT_CURRENCY;

function ofValue<T>(saved: T | null | undefined, read: T | null | undefined): FieldSource {
  const a = saved === '' ? null : (saved ?? null);
  const b = read === '' ? null : (read ?? null);
  if (a === null && b === null) return 'none';
  return a === b ? 'document' : 'edited';
}

function ofText(saved: string | null | undefined, read: string | null | undefined): FieldSource {
  return ofValue(text(saved), text(read));
}

const isAmount = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(Number(value)) && (value as unknown) !== '';

function sameAmount(a: number, b: number): boolean {
  return Math.abs(Number(a) - Number(b)) <= MARK_TOLERANCE + 1e-9;
}

function ofAmount(saved: number | null | undefined, read: number | null | undefined): FieldSource {
  const hasSaved = isAmount(saved);
  const hasRead = isAmount(read);
  if (!hasSaved && !hasRead) return 'none';
  return hasSaved && hasRead && sameAmount(saved, read) ? 'document' : 'edited';
}

/** Digits only, left-padded to 9 (TaxIds.Normalize); null for a blank or malformed one. */
export function normalizeTaxId(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/[\s-]/g, '');
  if (!digits || digits.length > 9 || !/^\d+$/.test(digits)) return null;
  return digits.padStart(9, '0');
}

/**
 * The supplier is the one read when it is the same one the server matched (by id); else by ח.פ.
 * when both the document and the chosen or typed supplier have one; else by name, ignoring case.
 * Nothing read and nothing chosen is no mark.
 */
function supplierSource(
  current: InvoiceDraft,
  loaded: InvoiceDraft,
  suppliers: readonly Supplier[],
): FieldSource {
  if (loaded.supplierId != null && current.supplierId === loaded.supplierId) return 'document';

  const chosen =
    current.supplierId != null ? suppliers.find((s) => s.id === current.supplierId) : undefined;
  const currentTaxId = normalizeTaxId(
    current.supplierId != null ? chosen?.taxId : current.supplierTaxId,
  );
  const currentName = text(current.supplierId != null ? chosen?.name : current.supplierName);

  const readTaxId = normalizeTaxId(loaded.supplierTaxId);
  if (readTaxId && currentTaxId) return readTaxId === currentTaxId ? 'document' : 'edited';

  const readName = text(loaded.supplierName);
  if (readName && currentName && readName.toLowerCase() === currentName.toLowerCase()) {
    return 'document';
  }
  if (!readName && !readTaxId && current.supplierId == null && !currentName) return 'none';
  return 'edited';
}

/** The same lines, in any order: name (trimmed), unit price and quantity. Not the category. */
function linesSource(current: readonly DraftLine[], loaded: readonly DraftLine[]): FieldSource {
  if (current.length === 0 && loaded.length === 0) return 'none';
  if (current.length !== loaded.length) return 'edited';

  const unmatched = [...loaded];
  for (const line of current) {
    const match = unmatched.findIndex(
      (read) =>
        text(read.name) === text(line.name) &&
        isAmount(read.unitPrice) &&
        isAmount(line.unitPrice) &&
        sameAmount(read.unitPrice, line.unitPrice) &&
        isAmount(read.quantity) &&
        isAmount(line.quantity) &&
        sameAmount(read.quantity, line.quantity),
    );
    if (match < 0) return 'edited';
    unmatched.splice(match, 1);
  }
  return 'document';
}
