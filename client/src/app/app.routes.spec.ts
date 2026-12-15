import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';

/** A JWT-shaped token whose `exp` is `hours` from now (the guards read only `exp`). */
const tokenExpiringIn = (hours: number) => {
  const exp = Math.floor(Date.now() / 1000) + hours * 3600;
  return `header.${btoa(JSON.stringify({ exp }))}.signature`;
};
const inAnHour = () => tokenExpiringIn(1);
const anHourAgo = () => tokenExpiringIn(-1);

/**
 * The routes of the new navigation (D-23, D-24). No outlet is rendered: the router resolves the
 * guards and redirects, and lazy pages are only loaded, never created.
 */
describe('app routes', () => {
  let router: Router;
  let token: string | null;

  beforeEach(() => {
    token = inAnHour();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: { getToken: () => token, currentUser$: of(null), logout: () => undefined },
        },
      ],
    });
    router = TestBed.inject(Router);
  });

  const go = async (url: string) => {
    await router.navigateByUrl(url);
    return router.url;
  };

  it('a signed-in user at / lands on /home', async () => {
    expect(await go('/')).toBe('/home');
  });

  it('/dashboard and /reports redirect to /home', async () => {
    expect(await go('/dashboard')).toBe('/home');
    expect(await go('/reports')).toBe('/home');
  });

  it('/upload still opens (until R4.1), and so do review and the invoices', async () => {
    expect(await go('/upload')).toBe('/upload');
    expect(await go('/review/7')).toBe('/review/7');
    expect(await go('/invoices/new')).toBe('/invoices/new');
    expect(await go('/invoices/12')).toBe('/invoices/12');
    expect(await go('/settings')).toBe('/settings');
  });

  it('a guest at / sees the landing page', async () => {
    token = null;
    expect(await go('/')).toBe('/');
  });

  it('a signed-out user at /home, or at an old address, goes to /login', async () => {
    token = null;
    expect(await go('/home')).toBe('/login');
    expect(await go('/dashboard')).toBe('/login');
    expect(await go('/review/7')).toBe('/login');
  });

  it('an expired token at / stays on the landing page, with its demo button', async () => {
    token = anHourAgo();
    expect(await go('/')).toBe('/');
  });

  it('an expired token at /home goes to /login before any API call', async () => {
    token = anHourAgo();
    expect(await go('/home')).toBe('/login');
    expect(await go('/review/7')).toBe('/login');
    TestBed.inject(HttpTestingController).verify();
  });

  it('a token that cannot be read counts as expired', async () => {
    token = 'not-a-jwt';
    expect(await go('/')).toBe('/');
    expect(await go('/home')).toBe('/login');
  });
});
