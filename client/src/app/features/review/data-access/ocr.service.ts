import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ExtractedData } from '../../invoices/models/invoice.model';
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
  validate(data: ExtractedData): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/validate`, data);
  }
}
