import { HttpErrorResponse } from '@angular/common/http';
import { parseHttpError } from './problem-details';

const FALLBACK = 'שגיאה כללית';
const NETWORK = 'לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שוב.';

function httpError(status: number, error: unknown): HttpErrorResponse {
  return new HttpErrorResponse({ status, error });
}

describe('parseHttpError', () => {
  describe('network failures', () => {
    it('treats a non-HTTP error as a network failure', () => {
      expect(parseHttpError(new Error('boom'), FALLBACK)).toEqual({
        status: 0,
        message: NETWORK,
        fieldErrors: {},
      });
    });

    it('treats HTTP status 0 as a network failure', () => {
      expect(parseHttpError(httpError(0, 'ignored'), FALLBACK).message).toBe(NETWORK);
    });
  });

  describe('plain string bodies', () => {
    it('shows a non-empty string body as is', () => {
      expect(parseHttpError(httpError(409, 'החשבונית כבר קיימת'), FALLBACK)).toEqual({
        status: 409,
        message: 'החשבונית כבר קיימת',
        fieldErrors: {},
      });
    });

    it('uses the fallback for a blank string body', () => {
      expect(parseHttpError(httpError(500, '   '), FALLBACK)).toEqual({
        status: 500,
        message: FALLBACK,
        fieldErrors: {},
      });
    });
  });

  describe('ProblemDetails bodies', () => {
    it('joins the first message of each field and keys them by server field name', () => {
      const result = parseHttpError(
        httpError(400, {
          title: 'One or more validation errors occurred.',
          errors: {
            '$.invoiceDate': ['תאריך לא תקין', 'הודעה שנייה'],
            InvoiceNumber: ['מספר חשבונית חסר'],
          },
        }),
        FALLBACK,
      );

      expect(result.status).toBe(400);
      expect(result.fieldErrors).toEqual({
        InvoiceDate: 'תאריך לא תקין',
        InvoiceNumber: 'מספר חשבונית חסר',
      });
      expect(result.message).toBe('תאריך לא תקין | מספר חשבונית חסר');
    });

    it('normalizes nested and indexed field paths to their root field', () => {
      const result = parseHttpError(
        httpError(400, {
          errors: { 'items[0].name': ['שם פריט חסר'], 'supplier.taxId': ['ח.פ לא תקין'] },
        }),
        FALLBACK,
      );

      expect(result.fieldErrors).toEqual({ Items: 'שם פריט חסר', Supplier: 'ח.פ לא תקין' });
    });

    it('keeps a key that has no field name before a path separator', () => {
      const result = parseHttpError(
        httpError(400, { errors: { '[0]': ['שגיאה בשורה'] } }),
        FALLBACK,
      );

      expect(result.fieldErrors).toEqual({ '[0]': 'שגיאה בשורה' });
    });

    it('skips fields whose messages are empty or not an array', () => {
      const result = parseHttpError(
        httpError(400, {
          detail: 'פירוט',
          errors: { Empty: [], NotArray: 'oops' as unknown as string[] },
        }),
        FALLBACK,
      );

      expect(result.fieldErrors).toEqual({});
      expect(result.message).toBe('פירוט');
    });

    it('uses detail when there are no field errors', () => {
      const result = parseHttpError(
        httpError(404, { title: 'Not Found', detail: 'המסמך לא נמצא' }),
        FALLBACK,
      );

      expect(result).toEqual({ status: 404, message: 'המסמך לא נמצא', fieldErrors: {} });
    });

    it('uses title when there is no detail', () => {
      expect(parseHttpError(httpError(403, { title: 'Forbidden' }), FALLBACK).message).toBe(
        'Forbidden',
      );
    });

    it('uses the fallback when there is neither detail nor title', () => {
      expect(parseHttpError(httpError(500, {}), FALLBACK).message).toBe(FALLBACK);
    });
  });

  it('uses the fallback for an empty body', () => {
    expect(parseHttpError(httpError(500, null), FALLBACK)).toEqual({
      status: 500,
      message: FALLBACK,
      fieldErrors: {},
    });
  });
});
