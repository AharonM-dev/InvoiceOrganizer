import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';
import type { PeriodDto, PeriodExportDto, PeriodSummaryDto } from './period.models';

/** The periods API (server: Controllers/PeriodsController.cs). A period is named by its start. */
@Injectable({ providedIn: 'root' })
export class PeriodService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/periods`;

  /** Every period up to the current one, newest first. */
  list(): Observable<PeriodDto[]> {
    return this.http.get<PeriodDto[]>(this.base);
  }

  get(start: string): Observable<PeriodDto> {
    return this.http.get<PeriodDto>(`${this.base}/${start}`);
  }

  summary(start: string): Observable<PeriodSummaryDto> {
    return this.http.get<PeriodSummaryDto>(`${this.base}/${start}/summary`);
  }

  /** Records the export and returns the file's rows; the client builds the file. */
  export(start: string): Observable<PeriodExportDto> {
    return this.http.post<PeriodExportDto>(`${this.base}/${start}/export`, {});
  }

  /** Marks the period sent; with no date the server takes today. Never an empty body. */
  markSent(start: string, sentAt: string | null): Observable<PeriodDto> {
    return this.http.put<PeriodDto>(`${this.base}/${start}/sent`, sentAt ? { sentAt } : {});
  }

  unmarkSent(start: string): Observable<PeriodDto> {
    return this.http.delete<PeriodDto>(`${this.base}/${start}/sent`);
  }
}
