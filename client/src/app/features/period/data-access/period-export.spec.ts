import { Workbook } from 'exceljs';
import { buildPeriodWorkbook } from './period-export';
import type { PeriodExportRow } from './period.models';

const rows: PeriodExportRow[] = [
  {
    invoiceId: 11,
    supplierName: 'ספק א׳',
    supplierTaxId: '515151515',
    invoiceNumber: 'A-1',
    invoiceDate: '2026-11-01',
    documentType: 'TaxInvoice',
    preVat: 1000,
    vat: 180,
    total: 1180,
    allocationNumber: '123456789',
  },
  {
    invoiceId: 12,
    supplierName: 'ספק ב׳',
    supplierTaxId: null,
    invoiceNumber: 'B-7',
    invoiceDate: '2026-11-30',
    documentType: 'TaxInvoiceReceipt',
    preVat: 50.5,
    vat: 0,
    total: 50.5,
    allocationNumber: null,
  },
  {
    invoiceId: 13,
    supplierName: 'ספק ג׳',
    supplierTaxId: '000000018',
    invoiceNumber: 'C-2',
    invoiceDate: '2026-11-30',
    documentType: null,
    preVat: 10,
    vat: 1.8,
    total: 11.8,
    allocationNumber: null,
  },
];

describe('buildPeriodWorkbook (spec §5.1)', () => {
  let sheetValues: unknown[][];
  let rightToLeft: boolean | undefined;

  beforeAll(async () => {
    // Written and read back, as the accountant's spreadsheet would open it.
    const written = await buildPeriodWorkbook(rows);
    const buffer = await written.xlsx.writeBuffer();
    const read = new Workbook();
    await read.xlsx.load(buffer);
    const sheet = read.worksheets[0];
    rightToLeft = sheet.views[0]?.rightToLeft;
    sheetValues = [];
    sheet.eachRow((row) => sheetValues.push((row.values as unknown[]).slice(1)));
  });

  it('has the nine columns in order, right to left', () => {
    expect(sheetValues[0]).toEqual([
      'ספק',
      'ח.פ.',
      'מספר',
      'תאריך',
      'סוג מסמך',
      'לפני מע״מ',
      'סכום המע״מ',
      'סה״כ',
      'מספר הקצאה',
    ]);
    expect(rightToLeft).toBeTrue();
  });

  it('keeps the server order, with Hebrew document types and numeric amounts', () => {
    expect(sheetValues.length).toBe(4);
    expect(sheetValues.slice(1).map((r) => r[2])).toEqual(['A-1', 'B-7', 'C-2']);
    expect(sheetValues[1][4]).toBe('חשבונית מס');
    expect(sheetValues[2][4]).toBe('חשבונית מס / קבלה');
    expect(sheetValues[3][4] ?? '').toBe('');
    for (const row of sheetValues.slice(1)) {
      for (const amount of row.slice(5, 8)) expect(typeof amount).toBe('number');
    }
    expect(sheetValues[1].slice(5, 8)).toEqual([1000, 180, 1180]);
  });

  it('writes the invoice date as that calendar day', () => {
    const date = sheetValues[1][3] as Date;
    expect(date instanceof Date).toBeTrue();
    expect(date.toISOString().slice(0, 10)).toBe('2026-11-01');
  });
});
