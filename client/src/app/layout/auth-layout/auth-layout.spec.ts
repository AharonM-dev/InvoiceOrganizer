import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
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
  const formPane = () => el().querySelector('.auth-form') as HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
  });

  it('puts the brand first in the form pane, then the projected page content', () => {
    const children = Array.from(formPane().children).map((c) => c.id || c.tagName.toLowerCase());
    expect(children).toEqual(['app-brand', 'page-heading', 'page-form']);
  });

  it('shows the "how it works" pane', () => {
    expect(el().querySelector('aside.auth-visual .auth-visual-title')).not.toBeNull();
    expect(el().querySelectorAll('.auth-point').length).toBe(3);
  });

  it('marks the host compact only when asked', async () => {
    expect(layout().classList).not.toContain('is-compact');
    fixture.componentInstance.compact.set(true);
    await fixture.whenStable();
    expect(layout().classList).toContain('is-compact');
  });
});
