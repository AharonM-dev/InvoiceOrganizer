/**
 * Whether a JWT can no longer be used: its `exp` has passed, it has no `exp`, or it can't be read.
 * The server always sets `exp` and requires one (TokenService, JwtBearer's defaults), so a token
 * without it would be refused anyway. Only the payload is read; the server checks the signature.
 */
export function isTokenExpired(token: string, now = Date.now()): boolean {
  const exp = readExp(token);
  return exp === null || exp * 1000 <= now;
}

/** The `exp` claim (seconds since 1970), or null when the token has none or isn't a JWT. */
function readExp(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    // base64url to base64; atob accepts it without the '=' padding.
    const payload: unknown = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    const exp = (payload as { exp?: unknown } | null)?.exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? exp : null;
  } catch {
    return null;
  }
}
