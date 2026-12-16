import { COPY } from '../../../core/copy/he';

export interface Invoice {
  id: number;
  invoiceNumber: string;

  vendor: string;

  date: Date | string;
  amount: number;

  /** Whether a stored file exists (fetch it via DocumentsService, never by path). */
  hasFile?: boolean;
}

/** Server enums, serialized by name. */
export type InvoiceStatus = 'PendingReview' | 'Approved';
export type DocumentType = 'TaxInvoice' | 'Receipt' | 'TaxInvoiceReceipt';

export const DOCUMENT_TYPE_LABELS = COPY.documentTypes satisfies Record<DocumentType, string>;

/** A saved line (server: InvoiceItemDetailDto). */
export interface InvoiceItemDetailDto {
  id: number;
  name: string;
  unitPrice: number;
  quantity: number;
  /** Null: the line uses the invoice's default category. */
  categoryId: number | null;
}

/** GET /api/invoices/{id}, and the response of POST and PUT (server: InvoiceDetailDto). */
export interface InvoiceDetailDto {
  id: number;
  invoiceNumber: string;
  /** ISO date, YYYY-MM-DD. */
  invoiceDate: string;
  status: InvoiceStatus;
  documentType: DocumentType | null;
  supplierId: number;
  supplierName: string | null;
  categoryId: number | null;
  /** Σ unit price × quantity of the lines. Not summed: sums use `amount`. */
  itemsTotal: number;
  subtotal: number | null;
  vatAmount: number | null;
  total: number | null;
  currency: string;
  allocationNumber: string | null;
  dueDate: string | null;
  isPaid: boolean;
  hasFile: boolean;
  uploadedDocumentId: number | null;
  items: InvoiceItemDetailDto[];
}

export interface SaveInvoiceItemRequest {
  name: string;
  unitPrice: number | null;
  quantity: number | null;
  categoryId: number | null;
}

/** Body of POST /api/invoices (manual entry) and PUT /api/invoices/{id} (edit). */
export interface SaveInvoiceRequest {
  supplierId: number | null;
  invoiceNumber: string;
  /** ISO date, YYYY-MM-DD. */
  invoiceDate: string | null;
  documentType: DocumentType | null;
  categoryId: number | null;
  subtotal: number | null;
  vatAmount: number | null;
  total: number | null;
  currency: string;
  allocationNumber: string | null;
  dueDate: string | null;
  isPaid: boolean;
  items: SaveInvoiceItemRequest[];
}

/** A line of an extracted invoice draft (server: DTOs/Ocr/ExtractedItemDto). */
export interface ExtractedItemDto {
  name: string;
  /** Price of one unit; saved as InvoiceItem.Price. */
  unitPrice: number;
  /** Decimal (2.5 litres, 0.75 kg); must be greater than 0. */
  quantity: number;
  /** Line amount as printed on the invoice, if extracted. */
  lineTotal?: number | null;
  /** Null: the line uses the invoice's default category. */
  categoryId?: number | null;
}

/** Provider-neutral invoice draft (server: DTOs/Ocr/ExtractedData). */
export interface ExtractedData {
  uploadedDocumentId: number;
  supplierId?: number | null;
  supplierName?: string | null;
  /** Israeli company / business number (ח.פ / ע.מ), digits only. */
  supplierTaxId?: string | null;
  invoiceNumber?: string | null;
  /** ISO date, YYYY-MM-DD. */
  invoiceDate?: string | null;
  subtotal?: number | null;
  vatAmount?: number | null;
  total?: number | null;
  /** ISO 4217 code, e.g. "ILS". */
  currency?: string | null;
  documentType?: DocumentType | null;
  allocationNumber?: string | null;
  /** ISO date, YYYY-MM-DD. */
  dueDate?: string | null;
  isPaid?: boolean;
  /** Default category for lines without one. */
  categoryId?: number | null;
  items: ExtractedItemDto[];
  /** Non-blocking validation findings (Hebrew), shown on the review screen. */
  warnings: string[];
}

/** Success response of POST /api/ocr/validate. Errors arrive as ProblemDetails. */
export interface SaveDraftResult {
  isValid: boolean;
  invoiceId: number;
}

export interface InvoiceListDto {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  status: InvoiceStatus;
  /** Σ unit price × quantity of the lines. Not summed: sums use `amount`. */
  itemsTotal: number;
  /** Total including VAT as printed on the document; null when unknown. */
  total: number | null;
  /**
   * The amount summed for this invoice, including VAT, computed by the server (InvoiceAmounts):
   * the document total, else subtotal + VAT, else the lines.
   */
  amount: number;
  currency: string;
  supplierName: string | null;
  dueDate: string | null;
  isPaid: boolean;
  hasFile: boolean;
}

/**
 * The invoices that count in a summed figure: approved ones only (spec §5.1), the same rule the
 * server's summaries use (InvoiceAmounts.WhereCounted).
 */
export function countedInvoices<T extends { status: InvoiceStatus }>(invoices: T[]): T[] {
  return invoices.filter((i) => i.status === 'Approved');
}

/** Spending per category; a line without a category counts under its invoice's category. */
export interface CategorySummaryDto {
  categoryId: number | null;
  categoryName: string | null;
  count: number;
  total: number;
}

export interface DaySummaryDto {
  date: string;
  count: number;
  total: number;
}

export interface WeekSummaryDto {
  weekStart: string;
  count: number;
  total: number;
}

export interface MonthSummaryDto {
  year: number;
  month: number;
  count: number;
  total: number;
}

export interface YearSummaryDto {
  year: number;
  count: number;
  total: number;
}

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

/**
 * The query of GET /api/invoices/search (server: DTOs/InvoiceSearchDto.cs). Every part is
 * optional and they combine with AND. Dates are `yyyy-MM-dd`; `to` is inclusive.
 */
export interface InvoiceSearchQuery {
  /** Supplier name or invoice number; an amount when it reads as one ("450", "1,234.50"). */
  q?: string;
  /** A period's first day, as GET /api/periods names it. */
  period?: string;
  supplierId?: number;
  /** The invoice's own category. */
  categoryId?: number;
  /** Only invoices with no category of their own. */
  noCategory?: boolean;
  from?: string;
  to?: string;
  /** 0, then the response's `nextOffset` for the next 20. */
  offset?: number;
}

/** A row of the search: a list row with the supplier and the invoice's own category. */
export interface InvoiceSearchRow extends InvoiceListDto {
  supplierId: number;
  categoryId: number | null;
  categoryName: string | null;
}

/** Sums over every matching row on all pages: approved invoices only (spec §5.1). */
export interface InvoiceSearchSummary {
  /** Approved invoices summed. */
  count: number;
  /** Including VAT. */
  total: number;
  preVat: number;
  vat: number;
  /** Matching invoices still waiting for review, listed but not summed. */
  notCounted: number;
}

/** GET /api/invoices/search: up to 20 rows, newest date first, and one summary of all matches. */
export interface InvoiceSearchResult {
  items: InvoiceSearchRow[];
  /** Every matching row, on all pages. */
  rowCount: number;
  /** The offset of the next 20; null on the last page. */
  nextOffset: number | null;
  summary: InvoiceSearchSummary;
}
