import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import {
  InvoiceSearchQuery,
  InvoiceSearchResult,
} from '../../../shared/data-access/invoices/invoice.model';

/** A reporting period as the filter offers it: its first and last day (GET /api/periods). */
export interface PeriodOption {
  start: string;
  /** Inclusive. */
  end: string;
}

/**
 * GET /api/invoices/search: the invoices list's request (spec §4.2). The server filters,
 * pages by 20 and sums every match; the client sums nothing.
 */
@Injectable({ providedIn: 'root' })
export class InvoiceSearchService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/invoices/search`;

  search(query: InvoiceSearchQuery): Observable<InvoiceSearchResult> {
    return this.http.get<InvoiceSearchResult>(this.url, { params: searchParams(query) });
  }

  /** The user's periods, newest first, for the period filter (home reads the same list). */
  periods(): Observable<PeriodOption[]> {
    return this.http
      .get<PeriodOption[]>(`${environment.apiUrl}/periods`)
      .pipe(map((list) => list.map(({ start, end }) => ({ start, end }))));
  }
}

/** Only the parts that are set, in a fixed order; offset 0 is the default and left out. */
export function searchParams(query: InvoiceSearchQuery): HttpParams {
  let params = new HttpParams();
  const q = query.q?.trim();
  if (q) params = params.set('q', q);
  if (query.period) params = params.set('period', query.period);
  if (query.supplierId != null) params = params.set('supplierId', query.supplierId);
  if (query.categoryId != null) params = params.set('categoryId', query.categoryId);
  if (query.noCategory) params = params.set('noCategory', true);
  if (query.from) params = params.set('from', query.from);
  if (query.to) params = params.set('to', query.to);
  if (query.offset) params = params.set('offset', query.offset);
  return params;
}
