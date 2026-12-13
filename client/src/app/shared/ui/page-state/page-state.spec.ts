import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PageState, PageStateKind, PageStateLayout } from './page-state';

describe('PageState (app-page-state)', () => {
  let fixture: ComponentFixture<PageState>;
  const el = () => fixture.nativeElement as HTMLElement;
  const icon = () => el().querySelector('.page-state-icon');

  async function render(inputs: Record<string, unknown>) {
    fixture = TestBed.createComponent(PageState);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
  }

  it('announces loading politely and shows the spinner, whatever icon is passed', async () => {
    await render({ state: 'loading', icon: 'pi-receipt', message: 'טוען…' });
    expect(el().getAttribute('role')).toBe('status');
    expect(el().getAttribute('aria-live')).toBe('polite');
    expect(icon()?.classList).toContain('pi-spinner');
    expect(icon()?.classList).toContain('pi-spin');
    expect(icon()?.classList).not.toContain('pi-receipt');
    expect(el().querySelector('.page-state-message')?.textContent).toBe('טוען…');
  });

  it('announces an empty result politely with the given icon', async () => {
    await render({ state: 'empty', icon: 'pi-receipt' });
    expect(el().getAttribute('role')).toBe('status');
    expect(el().getAttribute('aria-live')).toBe('polite');
    expect(icon()?.classList).toContain('pi');
    expect(icon()?.classList).toContain('pi-receipt');
  });

  it('shows no icon for an empty state without one', async () => {
    await render({ state: 'empty' });
    expect(icon()).toBeNull();
  });

  it('makes an error an assertive alert, with a default icon', async () => {
    await render({ state: 'error', message: 'הטעינה נכשלה' });
    expect(el().getAttribute('role')).toBe('alert');
    expect(el().getAttribute('aria-live')).toBe('assertive');
    expect(icon()?.classList).toContain('pi-exclamation-circle');
  });

  it('keeps the icon out of the accessibility tree', async () => {
    await render({ state: 'error' });
    expect(icon()?.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders the heading as an h2 only when given', async () => {
    await render({ state: 'empty', message: 'אין נתונים' });
    expect(el().querySelector('h2')).toBeNull();

    fixture.componentRef.setInput('heading', 'אין נתונים להצגה');
    await fixture.whenStable();
    expect(el().querySelector('h2.page-state-heading')?.textContent).toBe('אין נתונים להצגה');
  });

  it('defaults to the hero layout and reflects state and layout on the host', async () => {
    await render({ state: 'empty' });
    expect(el().getAttribute('data-layout')).toBe('hero');
    expect(el().getAttribute('data-state')).toBe('empty');

    fixture.componentRef.setInput('layout', 'row');
    fixture.componentRef.setInput('state', 'error');
    await fixture.whenStable();
    expect(el().getAttribute('data-layout')).toBe('row');
    expect(el().getAttribute('data-state')).toBe('error');
    expect(el().getAttribute('role')).toBe('alert');
  });
});

@Component({
  imports: [PageState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-state [state]="state()" [layout]="layout()" message="נכשל">
      <button type="button" (click)="retries.set(retries() + 1)">נסה שוב</button>
    </app-page-state>
  `,
})
class Host {
  readonly state = signal<PageStateKind>('error');
  readonly layout = signal<PageStateLayout>('stack');
  readonly retries = signal(0);
}

describe('PageState actions', () => {
  it('projects actions after the message, and they stay interactive', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const host = fixture.nativeElement.querySelector('app-page-state') as HTMLElement;

    const children = [...host.children].map((c) => c.tagName.toLowerCase());
    expect(children).toEqual(['i', 'p', 'button']);

    host.querySelector('button')!.click();
    expect(fixture.componentInstance.retries()).toBe(1);
  });
});
