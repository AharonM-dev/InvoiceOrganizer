import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import {
  Invoice,
  InvoiceDetailDto,
  SaveInvoiceRequest,
} from '../../../shared/data-access/invoices/invoice.model';
import { environment } from '../../../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class InvoiceService {
  private apiUrl = `${environment.apiUrl}/invoices`;

  constructor(private http: HttpClient) {}

  getAll(filters?: any): Observable<Invoice[]> {
    let params = new HttpParams();
    if (filters) {
      Object.keys(filters).forEach((key) => {
        if (filters[key]) {
          params = params.set(key, filters[key]);
        }
      });
    }

    return this.http
      .get<any[]>(this.apiUrl, { params })
      .pipe(map((backendInvoices) => backendInvoices.map((b) => this.mapListItem(b))));
  }

  getDetail(id: number): Observable<InvoiceDetailDto> {
    return this.http.get<InvoiceDetailDto>(`${this.apiUrl}/${id}`);
  }

  /** Manual entry, without a file. */
  create(request: SaveInvoiceRequest): Observable<InvoiceDetailDto> {
    return this.http.post<InvoiceDetailDto>(this.apiUrl, request);
  }

  /** Replaces the header fields and all the lines; the status and the file are kept. */
  update(id: number, request: SaveInvoiceRequest): Observable<InvoiceDetailDto> {
    return this.http.put<InvoiceDetailDto>(`${this.apiUrl}/${id}`, request);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`);
  }

  /* List endpoint mapper. Reads ONLY fields present on InvoiceListDto:
       id, invoiceNumber, invoiceDate, amount, supplierName, hasFile.
     `amount` is the server's document total including VAT, the same figure reports and KPIs sum.
     No invented status / category / currency / timestamps. */
  private mapListItem(b: any): Invoice {
    return {
      id: b.id,
      invoiceNumber: b.invoiceNumber != null ? String(b.invoiceNumber) : '',
      vendor: b.supplierName ?? '',
      date: b.invoiceDate,
      amount: b.amount,
      hasFile: b.hasFile === true,
    };
  }
}
