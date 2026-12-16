/*
 * The API's period and waiting-list shapes, as the client reads them. Server: DTOs/Periods/PeriodDtos.cs,
 * Services/Periods/*.cs and DTOs/Documents/WaitingItemDto.cs. Codes are kebab-case (D-20). A period is
 * named by its start date, `yyyy-MM-dd`; every date here is a `yyyy-MM-dd` string unless it says otherwise.
 */

export type PeriodState = 'open' | 'ready' | 'awaiting-send' | 'sent' | 'no-invoices';
export type PeriodChangeKind = 'added' | 'fixed' | 'deleted';

/** An invoice added, fixed or deleted since the period's export, with its amounts before and after. */
export interface PeriodChange {
  kind: PeriodChangeKind;
  invoiceId: number;
  totalBefore: number | null;
  totalAfter: number | null;
  vatBefore: number | null;
  vatAfter: number | null;
  vatDifference: number;
}

export interface PeriodDto {
  start: string;
  /** Inclusive. */
  end: string;
  state: PeriodState;
  /** Approved invoices dated in the period. */
  invoiceCount: number;
  /** Documents and invoices of the period still waiting for review. */
  pendingCount: number;
  /** ISO date and time (UTC) of the last export, or null. */
  exportedAt: string | null;
  sentAt: string | null;
  previousSentAt: string | null;
  changed: boolean;
  vatDifference: number;
  changes: PeriodChange[];
}

export interface PendingSummary {
  count: number;
  /** How many of `count` have an estimated total. */
  estimatedCount: number;
  estimate: number;
}

export interface PeriodBar {
  start: string;
  end: string;
  total: number;
  /** The current bar, while its period is open: it covers the days so far. */
  partial: boolean;
  /**
   * An earlier bar while the current period is open: its first `days` days, the part the
   * sentence compares (D-14, D-30 A2). null on the current bar and once the period has ended.
   */
  sameDays: number | null;
}

export interface PeriodComparison {
  days: number;
  partial: boolean;
  current: number;
  /** null with no earlier period. */
  average: number | null;
  periodsUsed: number;
  /** Up to 5 earlier periods and the current one, oldest first. */
  bars: PeriodBar[];
}

export type CategoryShareKind = 'category' | 'uncategorized' | 'other';

export interface CategoryShare {
  kind: CategoryShareKind;
  categoryId: number | null;
  categoryName: string | null;
  amount: number;
  invoiceCount: number;
}

export interface SupplierShare {
  supplierId: number;
  supplierName: string;
  amount: number;
  invoiceCount: number;
}

export interface PeriodSummaryDto {
  period: PeriodDto;
  /** Approved only, including VAT. */
  total: number;
  preVat: number;
  vat: number;
  pending: PendingSummary;
  comparison: PeriodComparison;
  categories: CategoryShare[];
  suppliers: SupplierShare[];
}

export type DocumentTypeCode = 'TaxInvoice' | 'Receipt' | 'TaxInvoiceReceipt';

export interface PeriodExportRow {
  invoiceId: number;
  supplierName: string | null;
  supplierTaxId: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  documentType: DocumentTypeCode | null;
  preVat: number;
  vat: number;
  total: number;
  allocationNumber: string | null;
}

export interface PeriodExportDto {
  period: PeriodDto;
  /** Approved invoices, sorted by date, number and id. */
  rows: PeriodExportRow[];
  pendingLeftOut: number;
}

export type WaitingStatus = 'reading' | 'to-review' | 'failed';
export type FailureCode = 'unsupported-file' | 'service-unavailable' | 'unreadable';

/** A row of GET /api/documents/waiting: a document not yet approved, of any period. */
export interface WaitingItem {
  /** The document id. */
  id: number;
  status: WaitingStatus;
  supplierName: string | null;
  /** Only `to-review` rows have one. */
  estimatedTotal: number | null;
  /** The extracted date, else the upload date. */
  date: string;
  dateIsUploadDate: boolean;
  uploadedAt: string;
  fileType: 'pdf' | 'png' | 'jpg' | 'tiff' | '';
  checkCount: number;
  checks: unknown[];
  failureCode: FailureCode | null;
}
