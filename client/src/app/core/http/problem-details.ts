import { HttpErrorResponse } from '@angular/common/http';
import { COPY } from '../copy/he';

/** RFC 7807 body returned by the API; `errors` is present on 400 validation failures. */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  errors?: Record<string, string[]>;
}

export interface ParsedHttpError {
  status: number;
  /** A single user-facing message, never "[object Object]". */
  message: string;
  /** First message per field, keyed by the server field name (e.g. "InvoiceNumber"). */
  fieldErrors: Record<string, string>;
}

/** Turns any HttpClient error (ProblemDetails, plain string, network failure) into display text. */
export function parseHttpError(err: unknown, fallback: string): ParsedHttpError {
  const status = err instanceof HttpErrorResponse ? err.status : 0;
  const body: unknown = err instanceof HttpErrorResponse ? err.error : undefined;

  if (status === 0) {
    return { status, message: COPY.errors.network, fieldErrors: {} };
  }

  if (typeof body === 'string' && body.trim()) {
    return { status, message: body, fieldErrors: {} };
  }

  if (body && typeof body === 'object') {
    const problem = body as ProblemDetails;
    const fieldErrors: Record<string, string> = {};
    for (const [key, messages] of Object.entries(problem.errors ?? {})) {
      if (Array.isArray(messages) && messages.length) {
        fieldErrors[normalizeField(key)] = String(messages[0]);
      }
    }

    const fieldMessages = Object.values(fieldErrors);
    const message = fieldMessages.length
      ? fieldMessages.join(' | ')
      : (problem.detail ?? problem.title ?? fallback);
    return { status, message, fieldErrors };
  }

  return { status, message: fallback, fieldErrors: {} };
}

/** "$.invoiceDate" / "invoiceDate" → "InvoiceDate", to match server field names. */
function normalizeField(key: string): string {
  const name = key.replace(/^\$\./, '').split(/[.[]/)[0];
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : key;
}
