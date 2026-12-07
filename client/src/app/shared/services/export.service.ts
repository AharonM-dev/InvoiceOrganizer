import { Injectable } from '@angular/core';
import * as ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';

export interface ExcelColumn {
  header: string;
  key: string;
  width?: number;
}

export interface ExcelSheet {
  name: string;
  columns: ExcelColumn[];
  rows: any[];
}

@Injectable({
  providedIn: 'root',
})
export class ExportService {
  async exportToExcel(sheets: ExcelSheet[], filename: string = 'export') {
    const workbook = new ExcelJS.Workbook();

    sheets.forEach((sheet) => {
      const worksheet = workbook.addWorksheet(sheet.name);

      worksheet.views = [{ rightToLeft: true }];

      worksheet.columns = sheet.columns.map((col) => ({
        header: col.header,
        key: col.key,
        width: col.width ?? 20,
      }));
      // Row 1 is the header row created by `columns`; bold it in place.
      worksheet.getRow(1).font = { bold: true };
      worksheet.addRows(sheet.rows);
    });

    const buffer = await workbook.xlsx.writeBuffer();
    this.saveAsExcelFile(buffer, filename, `xlsx`);
  }

  async exportToCSV(rows: any[], filename: string = 'export') {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Sheet1');
    
    if (rows.length > 0) {
      const keys = Object.keys(rows[0]);
      worksheet.columns = keys.map((key) => ({
        header: key,
        key,
        width: 20,
      }));

      worksheet.addRows(rows);
    }
    
    const buffer = await workbook.csv.writeBuffer();
    const blob = new Blob([buffer], { type: 'text/csv;charset=utf-8;' });
    saveAs(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
  }


 
  private saveAsExcelFile(buffer: any, fileName: string, extension: string) {
    const type =
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8';

    const blob = new Blob([buffer], { type });
    const fullFileName = fileName.endsWith(`.${extension}`) ? fileName : `${fileName}.${extension}`;

    saveAs(blob, fullFileName);
  }
}
