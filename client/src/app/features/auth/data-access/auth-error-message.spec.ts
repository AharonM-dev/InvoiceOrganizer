import { HttpErrorResponse } from '@angular/common/http';
import { COPY } from '../../../core/copy/he';
import { authErrorMessage } from './auth-error-message';

function httpError(status: number, error: unknown): HttpErrorResponse {
  return new HttpErrorResponse({ status, error });
}

const LOGIN_GENERIC = 'אירעה שגיאה בהתחברות. נסה שנית';
const REGISTER_GENERIC = 'אירעה שגיאה ברישום. נסה שנית';
const BAD_CREDENTIALS = 'אימייל או סיסמה שגויים';
const INVALID_INPUT = 'הנתונים שהוזנו אינם תקינים. בדוק את הטופס ונסה שנית.';

describe('authErrorMessage', () => {
  it('returns the generic message for a non-HTTP error, per action', () => {
    expect(authErrorMessage(new Error('boom'), 'login')).toBe(LOGIN_GENERIC);
    expect(authErrorMessage('boom', 'register')).toBe(REGISTER_GENERIC);
  });

  it('reports a network failure for status 0', () => {
    const network = 'לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שוב.';
    expect(authErrorMessage(httpError(0, null), 'login')).toBe(network);
    expect(authErrorMessage(httpError(0, null), 'register')).toBe(network);
  });

  describe('validation errors', () => {
    it('maps each known field to one readable message, whatever the key casing', () => {
      const error = httpError(400, {
        errors: { Email: ['bad'], '$.password': ['short'], username: ['required'] },
      });

      expect(authErrorMessage(error, 'register')).toBe(
        'כתובת האימייל אינה תקינה · הסיסמה חייבת להכיל לפחות 6 תווים · יש להזין שם משתמש',
      );
    });

    it('uses one generic line for unknown fields, without repeating it', () => {
      const error = httpError(400, { errors: { Foo: ['x'], Bar: ['y'] } });

      expect(authErrorMessage(error, 'register')).toBe('הנתונים שהוזנו אינם תקינים');
    });

    it('ignores an errors value that is not a map', () => {
      expect(authErrorMessage(httpError(400, { errors: ['x'] }), 'register')).toBe(INVALID_INPUT);
      expect(authErrorMessage(httpError(400, { errors: null }), 'register')).toBe(INVALID_INPUT);
      expect(authErrorMessage(httpError(400, { errors: 'x' }), 'register')).toBe(INVALID_INPUT);
    });
  });

  describe('known server messages', () => {
    it('translates a plain-string body, ignoring case and a trailing period', () => {
      expect(authErrorMessage(httpError(400, 'Invalid credentials.'), 'login')).toBe(
        BAD_CREDENTIALS,
      );
    });

    it('translates a { message } body', () => {
      expect(
        authErrorMessage(httpError(409, { message: 'Email is already in use' }), 'register'),
      ).toBe('כתובת האימייל כבר קיימת במערכת');
    });

    it('translates a ProblemDetails detail or title', () => {
      expect(authErrorMessage(httpError(400, { detail: 'Username is required' }), 'register')).toBe(
        'יש להזין שם משתמש',
      );
      expect(authErrorMessage(httpError(401, { title: 'invalid credentials' }), 'register')).toBe(
        BAD_CREDENTIALS,
      );
    });

    it('skips non-string fields and unknown texts', () => {
      expect(
        authErrorMessage(httpError(500, { message: 42, title: 'Server error' }), 'login'),
      ).toBe(LOGIN_GENERIC);
    });
  });

  describe('status fallbacks', () => {
    it('401 on login means bad credentials', () => {
      expect(authErrorMessage(httpError(401, null), 'login')).toBe(BAD_CREDENTIALS);
    });

    it('401 on register is generic', () => {
      expect(authErrorMessage(httpError(401, null), 'register')).toBe(REGISTER_GENERIC);
    });

    it('400 and 422 mean invalid input', () => {
      expect(authErrorMessage(httpError(400, null), 'login')).toBe(INVALID_INPUT);
      expect(authErrorMessage(httpError(422, 'unrecognized'), 'register')).toBe(INVALID_INPUT);
    });

    it('429 means too many attempts', () => {
      expect(authErrorMessage(httpError(429, null), 'login')).toBe(
        'יותר מדי ניסיונות. המתן מעט ונסה שנית.',
      );
    });

    it('any other status is generic', () => {
      expect(authErrorMessage(httpError(503, null), 'login')).toBe(LOGIN_GENERIC);
    });

    it('an unknown server message falls back to the generic error from the copy module', () => {
      const unknown = httpError(500, { message: 'Something unexpected happened' });
      expect(authErrorMessage(unknown, 'login')).toBe(COPY.auth.errors.loginFailed);
      expect(authErrorMessage(unknown, 'register')).toBe(COPY.auth.errors.registerFailed);
    });
  });
});
