
export interface Invoice {
  id: number;
  invoiceNumber: string;
  
  vendor: string;

  vendorId?: number;
  date: Date | string;
  amount: number;

  items?: ExtractedItemDto[];

  filePath?: string;
}

export interface ExtractedItemDto {
  name?: string;
  price: number;
  quantity: number;
  categoryId?: number;
}

export interface ExtractedData {
  uploadedDocumentId: number;
  supplierId?: number;
  supplierName?: string;
  supplierSupNum?: number;
  invoiceDate?: string;
  invoiceNumber?: string;
  items: ExtractedItemDto[];
}

export interface InvoiceListDto {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  total: number;
  supplierName: string | null;
  filePath: string | null;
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
