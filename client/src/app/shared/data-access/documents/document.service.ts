import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { DocumentListItem, DocumentSource, DocumentStatus } from './document.model';

@Injectable({
  providedIn: 'root',
})
export class DocumentService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/documents`;

  /** The user's documents in the given statuses, newest first. */
  list(statuses: DocumentStatus[]): Observable<DocumentListItem[]> {
    const params = new HttpParams().set('status', statuses.join(','));
    return this.http.get<DocumentListItem[]>(this.apiUrl, { params });
  }

  /**
   * Downloads the original file as a blob. It goes through HttpClient (not an <img src> / <a href>
   * to the API) so the auth interceptor adds the JWT; the API never serves uploads publicly.
   */
  getFile(source: DocumentSource): Observable<Blob> {
    const url =
      'documentId' in source
        ? `${this.apiUrl}/${source.documentId}/file`
        : `${this.apiUrl}/by-invoice/${source.invoiceId}/file`;
    return this.http.get(url, { responseType: 'blob' });
  }

  /** Marks a document awaiting review (or a failed one) as rejected. */
  reject(id: number): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/${id}/reject`, null);
  }

  /** Re-queues a failed document for extraction; the result arrives over SignalR as usual. */
  retry(id: number): Observable<DocumentListItem> {
    return this.http.post<DocumentListItem>(`${this.apiUrl}/${id}/retry`, null);
  }
}
