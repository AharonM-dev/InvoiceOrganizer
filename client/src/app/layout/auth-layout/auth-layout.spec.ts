import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthLayout } from './auth-layout';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayout],
  template: `
    <app-auth-layout [compact]="compact()">
      <h2 id="page-heading">Page heading</h2>
      <form id="page-form"></form>
    </app-auth-layout>
  `,
})
class HostComponent {
  readonly compact = signal(false);
}

describe('AuthLayout (app-auth-layout)', () => {
  let fixture: ComponentFixture<HostComponent>;
  const el = () => fixture.nativeElement as HTMLElement;
  const layout = () => el().querySelector('app-auth-layout') as HTMLElement;
  const card = () => el().querySelector('.auth-card') as HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
  });

  it('puts the brand above the card, as a link back to the landing page', () => {
    const brandLink = el().querySelector('a.auth-brand') as HTMLAnchorElement;
    expect(brandLink.getAttribute('href')).toBe('/');
    expect(brandLink.querySelector('app-brand')).not.toBeNull();
    expect(brandLink.getAttribute('aria-label')).toMatch(/^Invoice Organizer/);
  });

  it('projects the page content into the card, in order', () => {
    const children = Array.from(card().children).map((c) => c.id);
    expect(children).toEqual(['page-heading', 'page-form']);
  });

  it('has one column: no side pane', () => {
    expect(el().querySelector('aside')).toBeNull();
  });

  it('marks the host compact only when asked', async () => {
    expect(layout().classList).not.toContain('is-compact');
    fixture.componentInstance.compact.set(true);
    await fixture.whenStable();
    expect(layout().classList).toContain('is-compact');
  });
});
