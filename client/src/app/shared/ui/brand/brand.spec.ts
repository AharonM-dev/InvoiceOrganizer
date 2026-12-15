import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Brand } from './brand';

describe('Brand (app-brand)', () => {
  let fixture: ComponentFixture<Brand>;
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Brand);
    await fixture.whenStable();
  });

  it('reads as the app name: the logo is decorative', () => {
    const logo = el().querySelector('svg.brand-logo');
    expect(logo).not.toBeNull();
    expect(logo?.getAttribute('aria-hidden')).toBe('true');
    expect(logo?.getAttribute('focusable')).toBe('false');
    expect(el().querySelector('.brand-name')?.textContent).toBe('Invoice Organizer');
  });

  it('is neither a link nor a heading', () => {
    expect(el().querySelector('a, h1, h2, h3, h4, h5, h6')).toBeNull();
  });

  it('defaults to md and reflects the size on the host', async () => {
    expect(el().getAttribute('data-size')).toBe('md');
    fixture.componentRef.setInput('size', 'sm');
    await fixture.whenStable();
    expect(el().getAttribute('data-size')).toBe('sm');
  });
});
