import { Injectable } from '@angular/core';
import type { Workbook } from 'exceljs';
import { COPY } from '../../../core/copy/he';
import { parseYmd } from './period-format';
import type { PeriodExportRow } from './period.models';

const columns = COPY.period.export.columns;

/** The nine columns of the file, in order (spec §5.1). */
export const EXPORT_COLUMNS = [
  { header: columns.supplier, key: 'supplier', width: 28 },
  { header: columns.taxId, key: 'taxId', width: 13 },
  { header: columns.number, key: 'number', width: 14 },
  { header: columns.date, key: 'date', width: 12 },
  { header: columns.documentType, key: 'documentType', width: 18 },
  { header: columns.preVat, key: 'preVat', width: 14 },
  { header: columns.vat, key: 'vat', width: 14 },
  { header: columns.total, key: 'total', width: 14 },
  { header: columns.allocationNumber, key: 'allocationNumber', width: 16 },
] as const;

const AMOUNT_FORMAT = '#,##0.00';
const DATE_FORMAT = 'dd/mm/yyyy';

/**
 * A date cell for a `yyyy-MM-dd` date. ExcelJS writes a Date by its UTC time, so the date is built
 * in UTC: a local midnight would land on the previous day east of Greenwich.
 */
function excelDate(value: string): Date {
  const [y, m, d] = parseYmd(value);
  return new Date(Date.UTC(y, m - 1, d));
}

/** A file row: Hebrew document types, amounts as numbers (never text), the server's order. */
export function exportRow(row: PeriodExportRow) {
  return {
    supplier: row.supplierName ?? '',
    taxId: row.supplierTaxId ?? '',
    number: row.invoiceNumber,
    date: excelDate(row.invoiceDate),
    documentType: row.documentType ? COPY.documentTypes[row.documentType] : '',
    preVat: row.preVat,
    vat: row.vat,
    total: row.total,
    allocationNumber: row.allocationNumber ?? '',
  };
}

/**
 * The period's file: one right-to-left sheet with the nine columns, a bold header row and the
 * rows in the order the server sent them. ExcelJS is loaded on first use, not with the page.
 */
export async function buildPeriodWorkbook(rows: readonly PeriodExportRow[]): Promise<Workbook> {
  const excel = await import('exceljs');
  const { Workbook } = (excel as unknown as { default?: typeof excel }).default ?? excel;
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet(COPY.period.export.sheet, {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = EXPORT_COLUMNS.map((c) => ({ ...c }));
  sheet.getRow(1).font = { bold: true };
  for (const key of ['preVat', 'vat', 'total'] as const)
    sheet.getColumn(key).numFmt = AMOUNT_FORMAT;
  sheet.getColumn('date').numFmt = DATE_FORMAT;
  sheet.addRows(rows.map(exportRow));
  return workbook;
}

/** Builds the file and hands it to the browser as a download. */
export async function downloadPeriodFile(
  rows: readonly PeriodExportRow[],
  fileName: string,
): Promise<void> {
  const workbook = await buildPeriodWorkbook(rows);
  const buffer = await workbook.xlsx.writeBuffer();
  const { saveAs } = await import('file-saver');
  saveAs(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  );
}

/** The download as a service, so tests can stand in for the browser's save. */
@Injectable({ providedIn: 'root' })
export class PeriodFile {
  download(rows: readonly PeriodExportRow[], fileName: string): Promise<void> {
    return downloadPeriodFile(rows, fileName);
  }
}
