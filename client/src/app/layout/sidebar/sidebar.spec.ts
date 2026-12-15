import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { COPY } from '../../core/copy/he';
import { SidebarComponent } from './sidebar';

describe('SidebarComponent (wording)', () => {
  let fixture: ComponentFixture<SidebarComponent>;
  const el = () => fixture.nativeElement as HTMLElement;
  const toggle = () => el().querySelector('.wf-side-collapse-btn') as HTMLButtonElement;
  const words = COPY.layout.sidebar;

  beforeEach(async () => {
    localStorage.removeItem('sidebar-collapsed');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { currentUser$: new BehaviorSubject(null), logout: () => undefined },
        },
      ],
    });
    fixture = TestBed.createComponent(SidebarComponent);
    await fixture.whenStable();
  });

  afterEach(() => {
    localStorage.removeItem('sidebar-collapsed');
    document.body.classList.remove('sidebar-lock');
  });

  it('takes the collapse toggle aria-label and title from the copy module', async () => {
    expect(toggle().getAttribute('aria-label')).toBe(words.collapseMenu);
    expect(toggle().getAttribute('title')).toBe(words.collapseMenu);

    toggle().click();
    await fixture.whenStable();
    expect(toggle().getAttribute('aria-label')).toBe(words.expandMenu);
    expect(toggle().getAttribute('title')).toBe(words.expandMenu);
  });

  it('names the menu items and the logout button from the copy module', () => {
    const labels = Array.from(el().querySelectorAll('.wf-side-item-label')).map((l) =>
      l.textContent?.trim(),
    );
    expect(labels).toEqual([
      COPY.nav.dashboard,
      COPY.nav.upload,
      COPY.nav.invoices,
      COPY.nav.reports,
      COPY.nav.settings,
    ]);
    expect(el().querySelector('.wf-side-logout')?.getAttribute('aria-label')).toBe(words.logout);
    expect(el().querySelector('.wf-side-toggle')?.getAttribute('aria-label')).toBe(words.openMenu);
  });
});
