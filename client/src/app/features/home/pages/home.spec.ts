import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { COPY } from '../../../core/copy/he';
import { HomeComponent } from './home';

const DEMO_USER = {
  id: 'u-1',
  email: 'demo-1@demo.invalid',
  username: 'משתמש הדגמה',
  token: 'demo-token',
};

describe('HomeComponent (landing)', () => {
  let fixture: ComponentFixture<HomeComponent>;
  let http: HttpTestingController;
  let router: Router;

  const el = () => fixture.nativeElement as HTMLElement;
  const demoButton = () => el().querySelector<HTMLButtonElement>('[data-testid="landing-demo"]')!;
  const alertText = () => el().querySelector('app-alert')?.textContent?.trim();
  const settled = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    localStorage.removeItem('user');
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(HomeComponent);
    await settled();
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem('user');
  });

  it('offers sign-up first, then the demo, and a plain login link', () => {
    const register = el().querySelector<HTMLAnchorElement>('.home-actions a')!;
    expect(register.textContent?.trim()).toBe(COPY.landing.register);
    expect(register.getAttribute('href')).toBe('/register');
    expect(demoButton().textContent?.trim()).toBe(COPY.auth.demo.enter);
    expect(el().querySelector('.home-login')?.getAttribute('href')).toBe('/login');
  });

  it('shows the four extraction tags on the document', () => {
    const tags = Array.from(el().querySelectorAll('.doc-tag')).map((t) => t.textContent?.trim());
    expect(tags).toEqual(['ספק', 'ח.פ.', 'תאריך', 'סכום']);
  });

  it('demo: signs the demo user in like login and goes to /dashboard', async () => {
    demoButton().click();
    const req = http.expectOne('/api/account/demo');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBeNull();
    req.flush(DEMO_USER);
    await settled();

    expect(JSON.parse(localStorage.getItem('user')!)).toEqual(
      jasmine.objectContaining({ id: 'u-1', token: 'demo-token' }),
    );
    expect(router.navigate).toHaveBeenCalledOnceWith(['/dashboard']);
  });

  it('demo: a double click sends one request, and the button says it is busy', async () => {
    demoButton().click();
    demoButton().click();
    await settled();

    const req = http.expectOne('/api/account/demo');
    expect(demoButton().getAttribute('aria-busy')).toBe('true');
    expect(demoButton().getAttribute('aria-disabled')).toBe('true');
    expect(demoButton().textContent?.trim()).toBe(COPY.auth.demo.loading);
    expect(el().querySelector('[role="status"]')?.textContent?.trim()).toBe(COPY.auth.demo.loading);

    demoButton().click();
    http.expectNone('/api/account/demo');
    req.flush(DEMO_USER);
  });

  it('demo: 429 shows our own message, not the server text, and frees the button', async () => {
    demoButton().click();
    http
      .expectOne('/api/account/demo')
      .flush(
        { title: 'Too Many Requests', detail: 'Demo limit reached' },
        { status: 429, statusText: 'Too Many Requests' },
      );
    await settled();

    expect(alertText()).toBe(COPY.auth.demo.tooMany);
    expect(demoButton().getAttribute('aria-busy')).toBe('false');
    expect(localStorage.getItem('user')).toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('demo: a network error shows the network message', async () => {
    demoButton().click();
    http.expectOne('/api/account/demo').error(new ProgressEvent('error'), { status: 0 });
    await settled();

    expect(alertText()).toBe(COPY.errors.network);
  });

  it('demo: a new try clears the last error', async () => {
    demoButton().click();
    http.expectOne('/api/account/demo').flush(null, { status: 500, statusText: 'Error' });
    await settled();
    expect(alertText()).toBe(COPY.auth.demo.failed);

    demoButton().click();
    await settled();
    expect(alertText()).toBeUndefined();
    http.expectOne('/api/account/demo').flush(DEMO_USER);
  });

  for (const [how, navigate] of [
    ['is refused', () => Promise.resolve(false)],
    ['fails (a page that does not load)', () => Promise.reject(new Error('chunk load failed'))],
  ] as const) {
    it(`demo: a move to the dashboard that ${how} frees the button and says so`, async () => {
      (router.navigate as jasmine.Spy).and.callFake(navigate);
      demoButton().click();
      http.expectOne('/api/account/demo').flush(DEMO_USER);
      // The navigate promise settles after the response; let its handler run, then render.
      await new Promise((resolve) => setTimeout(resolve));
      await settled();

      expect(alertText()).toBe(COPY.auth.demo.failed);
      expect(demoButton().getAttribute('aria-busy')).toBe('false');
      expect(demoButton().textContent?.trim()).toBe(COPY.auth.demo.enter);

      // A second click works: a new request, and this time the move goes through.
      (router.navigate as jasmine.Spy).and.resolveTo(true);
      demoButton().click();
      await settled();
      expect(alertText()).toBeUndefined();
      http.expectOne('/api/account/demo').flush(DEMO_USER);
      await settled();
      expect(router.navigate).toHaveBeenCalledTimes(2);
    });
  }
});
