import { DocumentType, InvoiceDetailDto, SaveInvoiceRequest } from '../models/invoice.model';

/**
 * The invoice fields beyond number, date, supplier and lines. Shared by the review screen (an
 * extracted draft) and the invoice form (manual entry and edit), so both read and write the same
 * names the server uses.
 */
export interface InvoiceHeaderValue {
  documentType?: DocumentType | null;
  /** Default category for lines without one. */
  categoryId?: number | null;
  /** Amounts as printed on the document. */
  subtotal?: number | null;
  vatAmount?: number | null;
  total?: number | null;
  /** ISO 4217, e.g. "ILS". */
  currency?: string | null;
  allocationNumber?: string | null;
  /** ISO date, YYYY-MM-DD. */
  dueDate?: string | null;
  isPaid?: boolean;
}

/** An editable line. `key` keeps the row identity stable while lines are added and removed. */
export interface InvoiceFormLine {
  key: number;
  name: string;
  unitPrice: number | null;
  quantity: number | null;
  /** Null: the line uses the invoice's default category. */
  categoryId: number | null;
}

export interface InvoiceForm extends InvoiceHeaderValue {
  supplierId: number | null;
  invoiceNumber: string;
  /** ISO date, YYYY-MM-DD. */
  invoiceDate: string | null;
  lines: InvoiceFormLine[];
}

export const DEFAULT_CURRENCY = 'ILS';

export function emptyLine(key: number): InvoiceFormLine {
  return { key, name: '', unitPrice: null, quantity: 1, categoryId: null };
}

/** A new manual invoice: dated today, in ILS, with one empty line. */
export function emptyInvoiceForm(today: string): InvoiceForm {
  return {
    supplierId: null,
    invoiceNumber: '',
    invoiceDate: today,
    documentType: null,
    categoryId: null,
    subtotal: null,
    vatAmount: null,
    total: null,
    currency: DEFAULT_CURRENCY,
    allocationNumber: null,
    dueDate: null,
    isPaid: false,
    lines: [emptyLine(1)],
  };
}

/** The edit form for a saved invoice. Line keys are 1..n. */
export function invoiceFormFromDetail(detail: InvoiceDetailDto): InvoiceForm {
  return {
    supplierId: detail.supplierId,
    invoiceNumber: detail.invoiceNumber,
    invoiceDate: detail.invoiceDate,
    documentType: detail.documentType,
    categoryId: detail.categoryId,
    subtotal: detail.subtotal,
    vatAmount: detail.vatAmount,
    total: detail.total,
    currency: detail.currency || DEFAULT_CURRENCY,
    allocationNumber: detail.allocationNumber,
    dueDate: detail.dueDate,
    isPaid: detail.isPaid,
    lines: detail.items.map((item, i) => ({
      key: i + 1,
      name: item.name,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      categoryId: item.categoryId,
    })),
  };
}

export function lineAmount(line: Pick<InvoiceFormLine, 'unitPrice' | 'quantity'>): number {
  return (Number(line.unitPrice) || 0) * (Number(line.quantity) || 0);
}

/** Σ unit price × quantity: the total the server saves (ItemsTotal). */
export function linesTotal(lines: InvoiceFormLine[]): number {
  return lines.reduce((sum, line) => sum + lineAmount(line), 0);
}

const isNumber = (value: unknown): boolean =>
  value !== null && value !== '' && Number.isFinite(Number(value));

/**
 * The first problem that would make the server reject the invoice, in Hebrew, or null.
 * Mirrors InvoiceInputValidator so the common mistakes are caught before the request.
 */
export function validateInvoiceForm(form: InvoiceForm): string | null {
  if (!form.supplierId) return 'יש לבחור ספק.';
  if (!form.invoiceNumber.trim()) return 'יש להזין מספר חשבונית.';
  if (!form.invoiceDate) return 'יש להזין תאריך חשבונית.';
  if (form.dueDate && form.dueDate < form.invoiceDate) {
    return 'תאריך התשלום לא יכול להיות לפני תאריך החשבונית.';
  }
  if (form.currency && !/^[A-Za-z]{3}$/.test(form.currency.trim())) {
    return 'קוד מטבע צריך להיות בן 3 אותיות (למשל ILS).';
  }

  const lines = form.lines;
  if (lines.length === 0) return 'יש לכלול לפחות פריט אחד.';
  if (lines.some((line) => !line.name.trim())) return 'יש להזין שם לכל פריט.';
  const badPrice = lines.some((line) => !isNumber(line.unitPrice));
  const badQuantity = lines.some((line) => !isNumber(line.quantity) || Number(line.quantity) <= 0);
  if (badPrice || badQuantity) return 'בכל פריט יש להזין מחיר ליחידה וכמות גדולה מ-0.';
  if (!form.categoryId && lines.some((line) => !line.categoryId)) {
    return 'יש לבחור קטגוריה לכל פריט, או קטגוריית ברירת מחדל לחשבונית.';
  }
  return null;
}

const amountOrNull = (value: number | null | undefined): number | null =>
  isNumber(value) ? Number(value) : null;

const textOrNull = (value: string | null | undefined): string | null => value?.trim() || null;

/** The request body for POST / PUT: trimmed, with empty optional fields sent as null. */
export function toSaveInvoiceRequest(form: InvoiceForm): SaveInvoiceRequest {
  return {
    supplierId: form.supplierId,
    invoiceNumber: form.invoiceNumber.trim(),
    invoiceDate: form.invoiceDate,
    documentType: form.documentType ?? null,
    categoryId: form.categoryId ?? null,
    subtotal: amountOrNull(form.subtotal),
    vatAmount: amountOrNull(form.vatAmount),
    total: amountOrNull(form.total),
    currency: (textOrNull(form.currency) ?? DEFAULT_CURRENCY).toUpperCase(),
    allocationNumber: textOrNull(form.allocationNumber),
    dueDate: form.dueDate || null,
    isPaid: !!form.isPaid,
    items: form.lines.map((line) => ({
      name: line.name.trim(),
      unitPrice: amountOrNull(line.unitPrice),
      quantity: amountOrNull(line.quantity),
      categoryId: line.categoryId ?? null,
    })),
  };
}
