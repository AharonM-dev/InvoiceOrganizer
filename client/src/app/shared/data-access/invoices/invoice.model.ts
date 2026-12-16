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
  /** Where each field's value came from; null for an invoice entered by hand (no extraction). */
  fieldSources: FieldSources | null;
  items: InvoiceItemDetailDto[];
}

/** Server: Services/Invoices/FieldSources.cs. Codes only; the client words them (G3-03). */
export type FieldSource = 'document' | 'edited' | 'none';

/** The fields extraction can fill. The category is not extracted, so it has no entry. */
export interface FieldSources {
  supplier: FieldSource;
  invoiceNumber: FieldSource;
  invoiceDate: FieldSource;
  documentType: FieldSource;
  subtotal: FieldSource;
  vatAmount: FieldSource;
  total: FieldSource;
  allocationNumber: FieldSource;
  currency: FieldSource;
  dueDate: FieldSource;
  items: FieldSource;
}

/** The stable codes of ExtractedDataValidator's findings (server: DTOs/Ocr/ExtractedData.cs). */
export type CheckCode =
  | 'no-lines'
  | 'line-mismatch'
  | 'lines-vs-subtotal'
  | 'lines-vs-total'
  | 'totals-mismatch'
  | 'tax-id-check-digit'
  | 'no-date'
  | 'future-date'
  | 'old-date'
  | 'allocation-missing';

/** One finding: a code and only the values that code uses (the others are left out). */
export interface ExtractionCheck {
  code: CheckCode;
  /** 1-based line number (line-mismatch). */
  line?: number;
  computed?: number;
  printed?: number;
  subtotal?: number;
  vatAmount?: number;
  total?: number;
  taxId?: string;
  /** ISO date, YYYY-MM-DD. */
  date?: string;
  years?: number;
  /** Pre-VAT amount above which an allocation number is needed (allocation-missing). */
  threshold?: number;
}

/** A row of GET /api/rules/allocation-thresholds: from this date, above this pre-VAT amount. */
export interface AllocationThreshold {
  /** ISO date, YYYY-MM-DD. */
  from: string;
  preVatAbove: number;
}

export interface SaveInvoiceItemRequest {
  name: string;
  unitPrice: number | null;
  quantity: number | null;
  categoryId: number | null;
}

/** Body of POST /api/invoices (manual entry) and PUT /api/invoices/{id} (edit). */
export interface SaveInvoiceRequest {
  /** With none, the server matches the supplier by tax id, then name, or creates it (Q-09). */
  supplierId: number | null;
  supplierName: string | null;
  supplierTaxId: string | null;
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
  /** The server's Hebrew text of the findings. Not shown: the client words `checks` (Q-10). */
  warnings?: string[];
  /** Non-blocking findings, as codes (spec §5.2a). */
  checks?: ExtractionCheck[];
}

/** The `code` of a 409 from GET /api/ocr/draft/{id} or POST /api/ocr/validate. */
export type DraftConflictCode = 'reading' | 'failed' | 'saved' | 'rejected';

/** Why a read failed (server: FailureCodes), on a 409 with code `failed`. */
export type ReadFailureCode = 'unsupported-file' | 'service-unavailable' | 'unreadable';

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
