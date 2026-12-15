import { HttpErrorResponse } from '@angular/common/http';
import { COPY } from '../../../core/copy/he';
import { demoErrorMessage } from './demo-error-message';

const httpError = (status: number, error: unknown = null) =>
  new HttpErrorResponse({ status, error });

describe('demoErrorMessage', () => {
  it('429 gets our own limit text, never the server detail', () => {
    const limited = httpError(429, { title: 'Too Many Requests', detail: 'Demo limit reached' });
    expect(demoErrorMessage(limited)).toBe(COPY.auth.demo.tooMany);
  });

  it('a network failure (status 0) is the usual network message', () => {
    expect(demoErrorMessage(httpError(0))).toBe(COPY.errors.network);
    expect(COPY.errors.network).toMatch(/ונסה שוב\.$/);
  });

  it('any other failure, even with a known server text, is the demo failure', () => {
    expect(demoErrorMessage(httpError(500))).toBe(COPY.auth.demo.failed);
    expect(demoErrorMessage(httpError(400, 'Invalid credentials'))).toBe(COPY.auth.demo.failed);
    expect(demoErrorMessage(new Error('boom'))).toBe(COPY.auth.demo.failed);
  });
});
