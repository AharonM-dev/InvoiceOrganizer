import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { forkJoin } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { InvoiceListDto, CategorySummaryDto } from '../../features/invoices/models/invoice.model';
import { ReportRange } from '../utils/invoiceAnalyticsDate';

@Injectable({ providedIn: 'root' })
export class InvoiceAnalytics {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  private readonly apiUrl = `${environment.apiUrl}/invoices`;

  getInvoices(query = '') {
    return this.http.get<InvoiceListDto[]>(`${this.apiUrl}${query}`);
  }

  getCategorySummary(query = '') {
    return this.http.get<CategorySummaryDto[]>(`${this.apiUrl}/summary/by-category${query}`);
  }

  getProfile() {
    return this.auth.getProfile();
  }

  hasAnyInvoices() {
    return this.http.get<boolean>(`${this.apiUrl}/exists`);
  }

  getDashboardData(dateQuery: { invoices: string; category: string }) {
    return forkJoin({
      invoices: this.getInvoices(dateQuery.invoices),
      categorySummary: this.getCategorySummary(dateQuery.category),
      profile: this.getProfile(),
      hasAnyInvoices: this.hasAnyInvoices(),
    });
  }

  getDashboardDataForMonth(year: number, month: number) {
    const paddedMonth = String(month).padStart(2, '0');
    const firstDay = `${year}-${paddedMonth}-01`;

    const lastDayOfMonth = new Date(year, month, 0).getDate();
    const lastDay = `${year}-${paddedMonth}-${String(lastDayOfMonth).padStart(2, '0')}`;

    return forkJoin({
      invoices: this.getInvoices(`?fromDate=${firstDay}&toDate=${lastDay}`),
      categorySummary: this.getCategorySummary(`?year=${year}&month=${month}`),
      profile: this.getProfile(),
      hasAnyInvoices: this.hasAnyInvoices(),
    });
  }

  getTrendData(range: ReportRange, from: string, to: string) {
    const base = `${this.apiUrl}/summary`;

    switch (range) {
      case 'daily':
        return this.http.get<any[]>(`${base}/by-day?from=${from}&to=${to}`);
      case 'weekly':
        return this.http.get<any[]>(`${base}/by-week?from=${from}&to=${to}`);
      case 'monthly':
        return this.http.get<any[]>(`${base}/by-month?from=${from}&to=${to}`);
      case 'yearly':
        return this.http.get<any[]>(`${base}/by-year?from=${from}&to=${to}`);
    }
  }
}
