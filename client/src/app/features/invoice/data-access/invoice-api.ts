import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';
import {
  AllocationThreshold,
  ExtractedData,
  InvoiceDetailDto,
  SaveDraftResult,
  SaveInvoiceRequest,
} from '../../../shared/data-access/invoices/invoice.model';
import { WaitingRef } from './next-document';

/** The part of a period (GET /api/periods) the exported-period note needs (G4-05 a). */
export interface PeriodRef {
  /** YYYY-MM-DD. */
  start: string;
  /** YYYY-MM-DD, inclusive. */
  end: string;
  /** ISO date and time of the last export, or null. */
  exportedAt: string | null;
}

/**
 * The calls of the invoice screen. Errors are ProblemDetails; a 409 on a draft carries `code`
 * (`reading`, `failed` with `failureCode`, `saved` with `invoiceId`, `rejected`).
 */
@Injectable({ providedIn: 'root' })
export class InvoiceApi {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl;

  /** A document's draft, as read and checked again today. */
  draft(documentId: number): Observable<ExtractedData> {
    return this.http.get<ExtractedData>(`${this.api}/ocr/draft/${documentId}`);
  }

  /** Approves a draft, or a failed document filled by hand, as an invoice. */
  approve(payload: ExtractedData): Observable<SaveDraftResult> {
    return this.http.post<SaveDraftResult>(`${this.api}/ocr/validate`, payload);
  }

  invoice(id: number): Observable<InvoiceDetailDto> {
    return this.http.get<InvoiceDetailDto>(`${this.api}/invoices/${id}`);
  }

  /** Manual entry, with no file. */
  create(request: SaveInvoiceRequest): Observable<InvoiceDetailDto> {
    return this.http.post<InvoiceDetailDto>(`${this.api}/invoices`, request);
  }

  update(id: number, request: SaveInvoiceRequest): Observable<InvoiceDetailDto> {
    return this.http.put<InvoiceDetailDto>(`${this.api}/invoices/${id}`, request);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.api}/invoices/${id}`);
  }

  /**
   * The user's saved invoice with this supplier and number, other than `excludeId` (D-30, A1):
   * `{ invoiceId }`, null for none.
   */
  duplicate(
    query: { supplierId: number; invoiceNumber: string },
    excludeId: number | null,
  ): Observable<{ invoiceId: number | null }> {
    let params = new HttpParams()
      .set('supplierId', query.supplierId)
      .set('invoiceNumber', query.invoiceNumber);
    if (excludeId != null) params = params.set('excludeId', excludeId);
    return this.http.get<{ invoiceId: number | null }>(`${this.api}/invoices/duplicate`, {
      params,
    });
  }

  /** The allocation-number schedule, earliest first (spec §5.2a). */
  allocationThresholds(): Observable<AllocationThreshold[]> {
    return this.http.get<AllocationThreshold[]>(`${this.api}/rules/allocation-thresholds`);
  }

  periods(): Observable<PeriodRef[]> {
    return this.http.get<PeriodRef[]>(`${this.api}/periods`);
  }

  /** What waits, newest first (the shell reads the same list). */
  waiting(): Observable<WaitingRef[]> {
    return this.http.get<WaitingRef[]>(`${this.api}/documents/waiting`);
  }
}
