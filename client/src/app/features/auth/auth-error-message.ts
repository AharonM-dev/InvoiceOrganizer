import { HttpErrorResponse } from '@angular/common/http';

export type AuthAction = 'login' | 'register';

// Known server messages (plain strings, `message`, or ProblemDetails `title`/`detail`).
const KNOWN_MESSAGES: Record<string, string> = {
  'invalid credentials': 'אימייל או סיסמה שגויים',
  'email is already in use': 'כתובת האימייל כבר קיימת במערכת',
  'username is required': 'יש להזין שם משתמש',
};

// One readable message per invalid field in a ValidationProblemDetails `errors` map.
const FIELD_MESSAGES: Record<string, string> = {
  email: 'כתובת האימייל אינה תקינה',
  password: 'הסיסמה חייבת להכיל לפחות 6 תווים',
  username: 'יש להזין שם משתמש',
};

/**
 * Turns an HTTP error from the account endpoints into a Hebrew message.
 * Handles plain-string bodies, `{ message }`, ProblemDetails and
 * ValidationProblemDetails, and never returns raw server objects.
 */
export function authErrorMessage(error: unknown, action: AuthAction): string {
  if (!(error instanceof HttpErrorResponse)) {
    return genericMessage(action);
  }

  if (error.status === 0) {
    return 'לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שנית.';
  }

  const body = error.error;

  const fieldErrors = validationMessages(body);
  if (fieldErrors.length > 0) {
    return fieldErrors.join(' · ');
  }

  for (const text of candidateTexts(body)) {
    const known = KNOWN_MESSAGES[text.trim().toLowerCase().replace(/\.$/, '')];
    if (known) return known;
  }

  if (error.status === 401 && action === 'login') {
    return 'אימייל או סיסמה שגויים';
  }
  if (error.status === 400 || error.status === 422) {
    return 'הנתונים שהוזנו אינם תקינים. בדוק את הטופס ונסה שנית.';
  }
  if (error.status === 429) {
    return 'יותר מדי ניסיונות. המתן מעט ונסה שנית.';
  }
  return genericMessage(action);
}

function genericMessage(action: AuthAction): string {
  return action === 'login'
    ? 'אירעה שגיאה בהתחברות. נסה שנית'
    : 'אירעה שגיאה ברישום. נסה שנית';
}

function candidateTexts(body: unknown): string[] {
  if (typeof body === 'string') return [body];
  if (body && typeof body === 'object') {
    const { message, detail, title } = body as Record<string, unknown>;
    return [message, detail, title].filter((v): v is string => typeof v === 'string');
  }
  return [];
}

function validationMessages(body: unknown): string[] {
  if (!body || typeof body !== 'object') return [];
  const errors = (body as Record<string, unknown>)['errors'];
  if (!errors || typeof errors !== 'object' || Array.isArray(errors)) return [];

  const messages = new Set<string>();
  for (const key of Object.keys(errors)) {
    // Keys may be "Email", "email" or "$.email" depending on the binder.
    const field = key.replace(/^\$\./, '').toLowerCase();
    messages.add(FIELD_MESSAGES[field] ?? 'הנתונים שהוזנו אינם תקינים');
  }
  return [...messages];
}
