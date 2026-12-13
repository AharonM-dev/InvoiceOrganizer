import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ExtractedData, SaveDraftResult } from '../../../shared/data-access/invoices/invoice.model';
import { environment } from '../../../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class OCRService {
  private apiUrl = `${environment.apiUrl}/ocr`;

  constructor(private http: HttpClient) {}

  getDraft(documentId: number): Observable<ExtractedData> {
    return this.http.get<ExtractedData>(`${this.apiUrl}/draft/${documentId}`);
  }

  /** Saves the reviewed draft. Fails with a ProblemDetails body (400 / 404 / 409). */
  validate(data: ExtractedData): Observable<SaveDraftResult> {
    return this.http.post<SaveDraftResult>(`${this.apiUrl}/validate`, data);
  }
}
