import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Alert, AlertSeverity } from './alert';

@Component({
  imports: [Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-alert
      [severity]="severity()"
      [dismissible]="dismissible()"
      (closed)="closedCount = closedCount + 1"
    >
      {{ message }}
      <a alertAction href="/back">חזרה</a>
    </app-alert>
  `,
})
class Host {
  readonly severity = signal<AlertSeverity>('error');
  readonly dismissible = signal(false);
  message = 'השמירה נכשלה.';
  closedCount = 0;
}

describe('Alert (app-alert)', () => {
  let fixture: ComponentFixture<Host>;
  const alert = () => fixture.nativeElement.querySelector('app-alert') as HTMLElement;
  const closeButton = () => alert().querySelector<HTMLButtonElement>('button.alert-close');

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  it('is an alert for an error, with the error icon', () => {
    expect(alert().getAttribute('role')).toBe('alert');
    expect(alert().querySelector('.pi-exclamation-circle')).not.toBeNull();
  });

  it('is a status for a success, with the success icon', async () => {
    fixture.componentInstance.severity.set('success');
    await fixture.whenStable();
    expect(alert().getAttribute('role')).toBe('status');
    expect(alert().querySelector('.pi-check-circle')).not.toBeNull();
    expect(alert().querySelector('.pi-exclamation-circle')).toBeNull();
  });

  it('projects the message, then the action, and hides the icon from screen readers', () => {
    expect(alert().querySelector('.alert-text')?.textContent?.trim()).toBe('השמירה נכשלה.');
    const action = alert().querySelector('a[alertAction]');
    expect(action?.previousElementSibling?.classList).toContain('alert-text');
    expect(alert().querySelector('.pi-exclamation-circle')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('has no close button unless dismissible', () => {
    expect(closeButton()).toBeNull();
  });

  it('has a named close button that emits closed', async () => {
    fixture.componentInstance.dismissible.set(true);
    await fixture.whenStable();

    const button = closeButton()!;
    expect(button.type).toBe('button');
    expect(button.getAttribute('aria-label')).toBe('סגור');

    button.click();
    expect(fixture.componentInstance.closedCount).toBe(1);
  });

  it('takes the close button name from closeLabel', async () => {
    const own = TestBed.createComponent(Alert);
    own.componentRef.setInput('dismissible', true);
    own.componentRef.setInput('closeLabel', 'סגור את ההודעה');
    await own.whenStable();
    const button = (own.nativeElement as HTMLElement).querySelector('button.alert-close');
    expect(button?.getAttribute('aria-label')).toBe('סגור את ההודעה');
  });
});
