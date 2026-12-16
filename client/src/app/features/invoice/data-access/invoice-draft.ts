import { COPY } from '../../../core/copy/he';
import {
  DocumentType,
  ExtractedData,
  InvoiceDetailDto,
  SaveInvoiceRequest,
} from '../../../shared/data-access/invoices/invoice.model';

/** An editable line. `key` keeps the row's identity while lines are added and removed. */
export interface DraftLine {
  key: number;
  name: string;
  unitPrice: number | null;
  quantity: number | null;
  /** Null: the line counts under the invoice's category. */
  categoryId: number | null;
  /** The line amount printed on the document, when extraction read one; never edited. */
  lineTotal: number | null;
}

/**
 * What the invoice screen edits, in both modes: a draft under review, a document filled by hand,
 * a new manual invoice or a saved one. Text fields are strings ('' is blank); amounts are numbers
 * or null.
 */
export interface InvoiceDraft {
  /** A supplier from the user's list; null means the one named by `supplierName` (Q-09). */
  supplierId: number | null;
  supplierName: string;
  /** ח.פ. as typed or read; checked live (spec §5.2a). */
  supplierTaxId: string;
  invoiceNumber: string;
  /** ISO date, YYYY-MM-DD. */
  invoiceDate: string | null;
  documentType: DocumentType | null;
  /** The invoice's category, also the default for lines without one. Optional (spec §5.3). */
  categoryId: number | null;
  subtotal: number | null;
  vatAmount: number | null;
  total: number | null;
  allocationNumber: string;
  currency: string;
  dueDate: string | null;
  isPaid: boolean;
  lines: DraftLine[];
}

/** A field of the screen, by the names a 400 and the checks use. */
export type DraftField =
  | 'supplier'
  | 'supplierTaxId'
  | 'invoiceNumber'
  | 'invoiceDate'
  | 'documentType'
  | 'categoryId'
  | 'subtotal'
  | 'vatAmount'
  | 'total'
  | 'allocationNumber'
  | 'items'
  | 'currency'
  | 'dueDate';

export const DEFAULT_CURRENCY = 'ILS';

const text = (value: string | null | undefined): string => value?.trim() ?? '';

/** The draft the server read from a document. Line keys start at `firstKey`. */
export function draftFromExtracted(data: ExtractedData, firstKey = 1): InvoiceDraft {
  return {
    supplierId: data.supplierId ?? null,
    supplierName: text(data.supplierName),
    supplierTaxId: text(data.supplierTaxId),
    invoiceNumber: text(data.invoiceNumber),
    invoiceDate: data.invoiceDate ?? null,
    documentType: data.documentType ?? null,
    categoryId: data.categoryId ?? null,
    subtotal: data.subtotal ?? null,
    vatAmount: data.vatAmount ?? null,
    total: data.total ?? null,
    allocationNumber: text(data.allocationNumber),
    currency: text(data.currency).toUpperCase() || DEFAULT_CURRENCY,
    dueDate: data.dueDate ?? null,
    isPaid: !!data.isPaid,
    lines: (data.items ?? []).map((item, i) => ({
      key: firstKey + i,
      name: item.name ?? '',
      unitPrice: item.unitPrice ?? null,
      quantity: item.quantity ?? null,
      categoryId: item.categoryId ?? null,
      lineTotal: item.lineTotal ?? null,
    })),
  };
}

/** A saved invoice. Its supplier is always one of the user's. */
export function draftFromDetail(detail: InvoiceDetailDto): InvoiceDraft {
  return {
    supplierId: detail.supplierId,
    supplierName: '',
    supplierTaxId: '',
    invoiceNumber: detail.invoiceNumber ?? '',
    invoiceDate: detail.invoiceDate,
    documentType: detail.documentType,
    categoryId: detail.categoryId,
    subtotal: detail.subtotal,
    vatAmount: detail.vatAmount,
    total: detail.total,
    allocationNumber: detail.allocationNumber ?? '',
    currency: detail.currency || DEFAULT_CURRENCY,
    dueDate: detail.dueDate,
    isPaid: detail.isPaid,
    lines: detail.items.map((item, i) => ({
      key: i + 1,
      name: item.name,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      categoryId: item.categoryId,
      lineTotal: null,
    })),
  };
}

/**
 * Manual entry, or a document whose read failed and is filled by hand: nothing filled but the
 * date (today, when given) and the currency. No lines: they are optional (D-29).
 */
export function emptyDraft(today: string | null): InvoiceDraft {
  return {
    supplierId: null,
    supplierName: '',
    supplierTaxId: '',
    invoiceNumber: '',
    invoiceDate: today,
    documentType: null,
    categoryId: null,
    subtotal: null,
    vatAmount: null,
    total: null,
    allocationNumber: '',
    currency: DEFAULT_CURRENCY,
    dueDate: null,
    isPaid: false,
    lines: [],
  };
}

export function emptyLine(key: number): DraftLine {
  return { key, name: '', unitPrice: null, quantity: 1, categoryId: null, lineTotal: null };
}

const isAmount = (value: unknown): value is number =>
  value !== null && value !== '' && Number.isFinite(Number(value));

const amountOrNull = (value: number | null | undefined): number | null =>
  isAmount(value) ? Number(value) : null;

const textOrNull = (value: string | null | undefined): string | null => text(value) || null;

/** Unit price × quantity: what the server saves for the line. */
export function lineAmount(line: Pick<DraftLine, 'unitPrice' | 'quantity'>): number {
  return (Number(line.unitPrice) || 0) * (Number(line.quantity) || 0);
}

/** "סכום הפריטים": Σ unit price × quantity, rounded to agorot. */
export function linesTotal(lines: readonly DraftLine[]): number {
  return roundAgorot(lines.reduce((sum, line) => sum + lineAmount(line), 0));
}

export function roundAgorot(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Digits only, with the spaces and dashes a ח.פ. is often printed with taken out. */
export function taxIdDigits(value: string): string {
  return value.replace(/[\s-]/g, '');
}

/** The body of POST and PUT /api/invoices: trimmed, blanks as null. */
export function toSaveRequest(draft: InvoiceDraft): SaveInvoiceRequest {
  const chosen = draft.supplierId != null;
  return {
    supplierId: draft.supplierId,
    supplierName: chosen ? null : textOrNull(draft.supplierName),
    supplierTaxId: chosen ? null : textOrNull(taxIdDigits(draft.supplierTaxId)),
    invoiceNumber: text(draft.invoiceNumber),
    invoiceDate: draft.invoiceDate || null,
    documentType: draft.documentType ?? null,
    categoryId: draft.categoryId ?? null,
    subtotal: amountOrNull(draft.subtotal),
    vatAmount: amountOrNull(draft.vatAmount),
    total: amountOrNull(draft.total),
    currency: (textOrNull(draft.currency) ?? DEFAULT_CURRENCY).toUpperCase(),
    allocationNumber: textOrNull(draft.allocationNumber),
    dueDate: draft.dueDate || null,
    isPaid: !!draft.isPaid,
    items: draft.lines.map((line) => ({
      name: text(line.name),
      unitPrice: amountOrNull(line.unitPrice),
      quantity: amountOrNull(line.quantity),
      categoryId: line.categoryId ?? null,
    })),
  };
}

/**
 * The body of POST /api/ocr/validate for a document: the same fields as a save, in the draft's
 * shape. With no supplier chosen, the server matches or creates it from the name and ח.פ. (D-8).
 */
export function toValidatePayload(draft: InvoiceDraft, documentId: number): ExtractedData {
  const request = toSaveRequest(draft);
  return {
    uploadedDocumentId: documentId,
    supplierId: request.supplierId,
    supplierName: request.supplierName,
    supplierTaxId: request.supplierTaxId,
    invoiceNumber: request.invoiceNumber,
    invoiceDate: request.invoiceDate,
    documentType: request.documentType,
    categoryId: request.categoryId,
    subtotal: request.subtotal,
    vatAmount: request.vatAmount,
    total: request.total,
    currency: request.currency,
    allocationNumber: request.allocationNumber,
    dueDate: request.dueDate,
    isPaid: request.isPaid,
    items: draft.lines.map((line, i) => ({
      name: request.items[i].name,
      unitPrice: request.items[i].unitPrice as number,
      quantity: request.items[i].quantity as number,
      lineTotal: line.lineTotal,
      categoryId: request.items[i].categoryId,
    })),
  };
}

/** True when the two drafts would save the same invoice (the "שמור" button shows otherwise). */
export function sameInvoice(a: InvoiceDraft, b: InvoiceDraft): boolean {
  return JSON.stringify(toSaveRequest(a)) === JSON.stringify(toSaveRequest(b));
}

/**
 * The problems the server would refuse, by field, checked before sending (InvoiceInputValidator,
 * SupplierResolver). Empty when the draft can be sent. Warnings are separate and never block.
 */
export function validateDraft(draft: InvoiceDraft): Partial<Record<DraftField, string>> {
  const errors: Partial<Record<DraftField, string>> = {};
  const copy = COPY.invoice.errors;

  if (draft.supplierId == null) {
    if (!text(draft.supplierName)) errors.supplier = copy.supplierRequired;
    const taxId = taxIdDigits(draft.supplierTaxId);
    if (taxId && !/^\d{1,9}$/.test(taxId)) errors.supplierTaxId = copy.taxIdInvalid;
  }
  if (!text(draft.invoiceNumber)) errors.invoiceNumber = copy.numberRequired;
  if (!draft.invoiceDate) errors.invoiceDate = copy.dateRequired;
  if (text(draft.currency) && !/^[A-Za-z]{3}$/.test(text(draft.currency))) {
    errors.currency = copy.currencyInvalid;
  }
  if (draft.dueDate && draft.invoiceDate && draft.dueDate < draft.invoiceDate) {
    errors.dueDate = copy.dueBeforeDate;
  }

  const lines = draft.lines;
  if (lines.length === 0) {
    const hasTotal =
      isAmount(draft.total) || (isAmount(draft.subtotal) && isAmount(draft.vatAmount));
    if (!hasTotal) errors.total = copy.totalNeeded;
  } else if (lines.some((line) => !text(line.name))) {
    errors.items = copy.lineName;
  } else if (lines.some((line) => !isAmount(line.unitPrice))) {
    errors.items = copy.linePrice;
  } else if (lines.some((line) => !isAmount(line.quantity) || Number(line.quantity) <= 0)) {
    errors.items = copy.lineQuantity;
  }
  return errors;
}

/** A server field name from a 400 ("InvoiceNumber", "Items") as the screen's field, if it has one. */
export function fieldOfServerKey(key: string): DraftField | null {
  const map: Record<string, DraftField> = {
    Supplier: 'supplier',
    SupplierId: 'supplier',
    SupplierName: 'supplier',
    SupplierTaxId: 'supplierTaxId',
    InvoiceNumber: 'invoiceNumber',
    InvoiceDate: 'invoiceDate',
    DocumentType: 'documentType',
    CategoryId: 'categoryId',
    Subtotal: 'subtotal',
    VatAmount: 'vatAmount',
    Total: 'total',
    AllocationNumber: 'allocationNumber',
    Items: 'items',
    Currency: 'currency',
    DueDate: 'dueDate',
  };
  return map[key] ?? null;
}
