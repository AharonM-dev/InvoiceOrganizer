import { isTokenExpired } from './token';

/** A JWT-shaped token with the given payload (base64url, no padding; the signature isn't read). */
function fakeJwt(payload: object): string {
  const part = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${part({ alg: 'HS512', typ: 'JWT' })}.${part(payload)}.signature`;
}

describe('isTokenExpired', () => {
  const now = Date.UTC(2026, 11, 15, 12, 0, 0);
  const seconds = now / 1000;

  it('a token whose exp is still ahead is usable', () => {
    expect(isTokenExpired(fakeJwt({ exp: seconds + 60 }), now)).toBeFalse();
  });

  it('a token whose exp has passed, or is now, is expired', () => {
    expect(isTokenExpired(fakeJwt({ exp: seconds - 60 }), now)).toBeTrue();
    expect(isTokenExpired(fakeJwt({ exp: seconds }), now)).toBeTrue();
  });

  it('a token with no numeric exp counts as expired (the server requires one)', () => {
    expect(isTokenExpired(fakeJwt({ sub: '1' }), now)).toBeTrue();
    expect(isTokenExpired(fakeJwt({ exp: String(seconds + 60) }), now)).toBeTrue();
  });

  it('a token that cannot be decoded counts as expired', () => {
    expect(isTokenExpired('token', now)).toBeTrue();
    expect(isTokenExpired('a.b', now)).toBeTrue();
    expect(isTokenExpired('a.%%%.c', now)).toBeTrue();
    expect(isTokenExpired(`a.${btoa('not json')}.c`, now)).toBeTrue();
    expect(isTokenExpired(`a.${btoa('null')}.c`, now)).toBeTrue();
  });

  it("the visual suite's mock token (tests/visual/support/mock-api.ts) is usable until 2100", () => {
    const visual =
      'eyJhbGciOiJIUzUxMiIsInR5cCI6IkpXVCJ9.eyJleHAiOjQxMDI0NDQ4MDB9.visual-test-signature';
    expect(isTokenExpired(visual, now)).toBeFalse();
    expect(isTokenExpired(visual, Date.UTC(2100, 0, 1))).toBeTrue();
  });

  it('reads base64url payloads, a Hebrew name included', () => {
    const json = JSON.stringify({ name: 'אהרון', exp: seconds + 60, x: '??>>' });
    const bytes = String.fromCharCode(...new TextEncoder().encode(json));
    const payload = btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(isTokenExpired(`a.${payload}.c`, now)).toBeFalse();
  });
});
