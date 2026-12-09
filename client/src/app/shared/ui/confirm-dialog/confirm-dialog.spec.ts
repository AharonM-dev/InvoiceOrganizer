import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ConfirmDialog } from './confirm-dialog';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConfirmDialog],
  template: `
    <app-confirm-dialog
      [open]="open()"
      header="Delete invoice"
      message="Delete it?"
      confirmLabel="Delete"
      confirmIcon="pi pi-trash"
      confirmSeverity="danger"
      [busy]="busy()"
      [confirmDisabled]="confirmDisabled()"
      (confirmed)="confirmed = confirmed + 1"
      (cancelled)="cancelled = cancelled + 1"
    >
      <p id="extra">extra content</p>
    </app-confirm-dialog>
  `,
})
class HostComponent {
  readonly open = signal(true);
  readonly busy = signal(false);
  readonly confirmDisabled = signal(false);
  confirmed = 0;
  cancelled = 0;
}

describe('ConfirmDialog (app-confirm-dialog)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const el = () => fixture.nativeElement as HTMLElement;
  const dialog = () => el().querySelector('dialog') as HTMLDialogElement;
  const buttons = () =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('.wf-dialog-footer button'));
  const confirmButton = () => buttons()[0];
  const cancelButton = () => buttons()[1];

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    document.body.appendChild(el());
    await fixture.whenStable();
  });

  afterEach(() => {
    if (dialog().open) dialog().close();
    fixture.destroy();
    el().remove();
  });

  it('shows the title, the message, the projected content and both buttons', () => {
    expect(dialog().open).toBeTrue();
    expect(el().querySelector('.wf-dialog-title')?.textContent?.trim()).toBe('Delete invoice');
    expect(el().querySelector('.wf-dialog-body')?.textContent).toContain('Delete it?');
    expect(el().querySelector('.wf-dialog-body #extra')).not.toBeNull();
    expect(confirmButton().textContent?.trim()).toBe('Delete');
    expect(confirmButton().classList).toContain('wf-btn-danger');
    expect(confirmButton().querySelector('i')?.className).toBe('pi pi-trash');
    expect(cancelButton().textContent?.trim()).toBe('ביטול');
  });

  it('emits confirmed and cancelled from the buttons', () => {
    confirmButton().click();
    cancelButton().click();
    expect(host.confirmed).toBe(1);
    expect(host.cancelled).toBe(1);
  });

  it('emits cancelled on Esc', async () => {
    dialog().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    expect(host.cancelled).toBe(1);
  });

  it('blocks confirm, cancel and Esc while busy, with a spinner on confirm', async () => {
    host.busy.set(true);
    await fixture.whenStable();

    expect(confirmButton().disabled).toBeTrue();
    expect(cancelButton().disabled).toBeTrue();
    expect(confirmButton().querySelector('i')?.classList).toContain('pi-spinner');

    // Clicks on a disabled button do nothing; the component checks `busy` too, for the clicks
    // that land before the re-render disables them.
    confirmButton().disabled = false;
    cancelButton().disabled = false;
    confirmButton().click();
    cancelButton().click();
    dialog().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();

    expect(host.confirmed).toBe(0);
    expect(host.cancelled).toBe(0);
    expect(dialog().open).toBeTrue();
  });

  it('disables only confirm while confirmDisabled', async () => {
    host.confirmDisabled.set(true);
    await fixture.whenStable();

    expect(confirmButton().disabled).toBeTrue();
    expect(cancelButton().disabled).toBeFalse();
  });
});
