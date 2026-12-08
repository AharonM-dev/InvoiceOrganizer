
export interface Invoice {
  id: number;
  invoiceNumber: string;
  
  vendor: string;

  vendorId?: number;
  date: Date | string;
  amount: number;

  items?: ExtractedItemDto[];

  /** Whether a stored file exists (fetch it via DocumentsService, never by path). */
  hasFile?: boolean;
}

/** A line of an extracted invoice draft (server: DTOs/Ocr/ExtractedItemDto). */
export interface ExtractedItemDto {
  name: string;
  /** Price of one unit; saved as InvoiceItem.Price. */
  unitPrice: number;
  quantity: number;
  /** Line amount as printed on the invoice, if extracted. */
  lineTotal?: number | null;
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
  total: number;
  supplierName: string | null;
  hasFile: boolean;
}

export interface CategorySummaryDto {
  categoryId: number;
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
