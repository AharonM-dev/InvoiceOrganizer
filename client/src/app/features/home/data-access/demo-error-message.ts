import { HttpErrorResponse } from '@angular/common/http';
import { COPY } from '../../../core/copy/he';

/**
 * The message for a failed demo entry (POST /api/account/demo). The call has no body, so no field
 * or credential message applies: a network failure gets the usual network text, the
 * per-connection limit (429) gets our own text, and anything else one demo failure text. The
 * server's ProblemDetails text is never shown (Q-10).
 */
export function demoErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return COPY.auth.errors.network;
    if (error.status === 429) return COPY.auth.demo.tooMany;
  }
  return COPY.auth.demo.failed;
}
