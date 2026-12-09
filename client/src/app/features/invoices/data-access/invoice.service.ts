import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { Invoice } from '../models/invoice.model';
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

  getById(id: number): Observable<Invoice> {
    return this.http.get<any>(`${this.apiUrl}/${id}`).pipe(map((b) => this.mapDetail(b)));
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`);
  }

  /* List endpoint mapper. Reads ONLY fields present on InvoiceListDto:
       id, invoiceNumber, invoiceDate, itemsTotal, supplierName, hasFile.
     `amount` is the line total (itemsTotal), the same figure reports and KPIs sum.
     No invented status / category / currency / timestamps. */
  private mapListItem(b: any): Invoice {
    return {
      id: b.id,
      invoiceNumber: b.invoiceNumber != null ? String(b.invoiceNumber) : '',
      vendor: b.supplierName ?? '',
      date: b.invoiceDate,
      amount: b.itemsTotal,
      hasFile: b.hasFile === true,
    };
  }

  /* Detail endpoint mapper. Reads InvoiceDetailDto:
       id, invoiceNumber, invoiceDate, itemsTotal, supplierId, supplierName,
       hasFile, items (id, name, unitPrice, quantity, categoryId). */
  private mapDetail(b: any): Invoice {
    return {
      id: b.id,
      invoiceNumber: b.invoiceNumber != null ? String(b.invoiceNumber) : '',
      vendor: b.supplierName ?? '',
      vendorId: b.supplierId,
      date: b.invoiceDate,
      amount: b.itemsTotal,
      hasFile: b.hasFile === true,
      items: b.items,
    };
  }
}
