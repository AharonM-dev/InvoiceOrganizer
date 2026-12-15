import { HttpErrorResponse } from '@angular/common/http';
import { COPY } from '../../../core/copy/he';

export type AuthAction = 'login' | 'register';

const ERRORS = COPY.auth.errors;

// Known server messages (plain strings, `message`, or ProblemDetails `title`/`detail`).
const KNOWN_MESSAGES: Record<string, string> = {
  'invalid credentials': ERRORS.badCredentials,
  'email is already in use': ERRORS.emailInUse,
  'username is required': ERRORS.usernameRequired,
};

// One readable message per invalid field in a ValidationProblemDetails `errors` map.
const FIELD_MESSAGES: Record<string, string> = {
  email: ERRORS.emailInvalid,
  password: ERRORS.passwordTooShort,
  username: ERRORS.usernameRequired,
};

/**
 * Turns an HTTP error from the account endpoints into a Hebrew message (COPY.auth.errors).
 * Handles plain-string bodies, `{ message }`, ProblemDetails and
 * ValidationProblemDetails, and never returns raw server objects.
 */
export function authErrorMessage(error: unknown, action: AuthAction): string {
  if (!(error instanceof HttpErrorResponse)) {
    return genericMessage(action);
  }

  if (error.status === 0) {
    return COPY.errors.network;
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
    return ERRORS.badCredentials;
  }
  if (error.status === 400 || error.status === 422) {
    return ERRORS.invalidInput;
  }
  if (error.status === 429) {
    return ERRORS.tooManyAttempts;
  }
  return genericMessage(action);
}

function genericMessage(action: AuthAction): string {
  return action === 'login' ? ERRORS.loginFailed : ERRORS.registerFailed;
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
    messages.add(FIELD_MESSAGES[field] ?? ERRORS.invalidField);
  }
  return [...messages];
}
