import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { WfDialog } from './wf-dialog';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WfDialog],
  template: `
    <button type="button" id="trigger">open</button>
    <wf-dialog
      #dlg
      [open]="open()"
      [busy]="busy()"
      [closable]="closable()"
      header="Title"
      (closeRequest)="onCloseRequest()"
    >
      @if (withField()) {
        <input id="field" />
      }
      <div wfDialogFooter><button type="button" id="ok">OK</button></div>
    </wf-dialog>
    <span id="host-ref">{{ dlg.overlayHost.className }}</span>
  `,
})
class HostComponent {
  readonly open = signal(false);
  readonly busy = signal(false);
  readonly closable = signal(true);
  readonly withField = signal(true);
  closeRequests = 0;
  // The parent owns `open`, like the app's pages.
  onCloseRequest(): void {
    this.closeRequests++;
    this.open.set(false);
  }
}

describe('WfDialog (wf-dialog)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const el = () => fixture.nativeElement as HTMLElement;
  const dialog = () => el().querySelector('dialog.wf-dialog') as HTMLDialogElement;
  const closeButton = () => el().querySelector('.wf-dialog-close') as HTMLButtonElement | null;
  const pressEscape = (target: Element = document.activeElement ?? dialog()) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );

  async function openDialog(): Promise<void> {
    host.open.set(true);
    await fixture.whenStable();
  }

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

  it('opens as a modal labelled by its title, and closes when open turns false', async () => {
    expect(dialog().open).toBeFalse();

    await openDialog();
    expect(dialog().open).toBeTrue();
    expect(dialog().matches(':modal')).toBeTrue();
    const title = el().querySelector(`#${dialog().getAttribute('aria-labelledby')}`);
    expect(title?.textContent?.trim()).toBe('Title');
    expect(closeButton()?.getAttribute('aria-label')).toBe('סגירה');

    host.open.set(false);
    await fixture.whenStable();
    expect(dialog().open).toBeFalse();
  });

  it('focuses the first field of the body, else the first footer button', async () => {
    await openDialog();
    expect(document.activeElement?.id).toBe('field');

    host.open.set(false);
    host.withField.set(false);
    await fixture.whenStable();
    await openDialog();
    expect(document.activeElement?.id).toBe('ok');
  });

  it('returns focus to the element that opened it', async () => {
    const trigger = el().querySelector('#trigger') as HTMLButtonElement;
    trigger.focus();
    await openDialog();
    expect(document.activeElement).not.toBe(trigger);

    host.open.set(false);
    await fixture.whenStable();
    expect(document.activeElement).toBe(trigger);
  });

  it('wraps Tab from the last stop to the first, and Shift+Tab back', async () => {
    await openDialog();
    const stops = () => [closeButton()!, el().querySelector('#field'), el().querySelector('#ok')];
    const tab = (shiftKey: boolean) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }),
      );

    (stops()[2] as HTMLElement).focus();
    tab(false);
    expect(document.activeElement).toBe(stops()[0]);
    tab(true);
    expect(document.activeElement).toBe(stops()[2]);
  });

  it('brings focus back inside when busy ends and focus had dropped out', async () => {
    await openDialog();
    host.busy.set(true);
    await fixture.whenStable();
    (document.activeElement as HTMLElement).blur(); // like a focused field that got disabled
    expect(dialog().contains(document.activeElement)).toBeFalse();

    host.busy.set(false);
    await fixture.whenStable();
    expect(document.activeElement?.id).toBe('field');
  });

  it('asks to close on Esc and on the close button', async () => {
    await openDialog();
    pressEscape();
    await fixture.whenStable();
    expect(host.closeRequests).toBe(1);
    expect(dialog().open).toBeFalse();

    await openDialog();
    closeButton()!.click();
    await fixture.whenStable();
    expect(host.closeRequests).toBe(2);
  });

  it('ignores Esc and disables the close button while busy', async () => {
    await openDialog();
    host.busy.set(true);
    await fixture.whenStable();

    pressEscape();
    closeButton()!.click();
    await fixture.whenStable();

    expect(host.closeRequests).toBe(0);
    expect(dialog().open).toBeTrue();
    expect(closeButton()!.disabled).toBeTrue();
    expect(dialog().getAttribute('aria-busy')).toBe('true');
  });

  it('leaves an Esc that a control inside already handled (e.g. an open select)', async () => {
    await openDialog();
    const field = el().querySelector('#field') as HTMLInputElement;
    field.addEventListener('keydown', (e) => e.preventDefault());

    pressEscape(field);
    await fixture.whenStable();
    expect(host.closeRequests).toBe(0);
  });

  it('has no close button and ignores Esc when not closable', async () => {
    host.closable.set(false);
    await openDialog();

    expect(closeButton()).toBeNull();
    pressEscape();
    await fixture.whenStable();
    expect(host.closeRequests).toBe(0);
  });

  it('reopens a dialog the browser closed on its own while busy', async () => {
    await openDialog();
    host.busy.set(true);
    await fixture.whenStable();

    // e.g. Chrome's close watcher on a repeated Esc. The close event is queued after close().
    const closed = new Promise((resolve) =>
      dialog().addEventListener('close', () => setTimeout(resolve), { once: true }),
    );
    dialog().close();
    await closed;
    expect(dialog().open).toBeTrue();
    expect(host.closeRequests).toBe(0);
  });

  it('ignores a close event that arrives after the dialog was opened again', async () => {
    await openDialog();
    host.open.set(false);
    await fixture.whenStable();
    await openDialog();

    // The close event of the first close() is a task of its own; here it lands after the reopen.
    dialog().dispatchEvent(new Event('close'));
    await fixture.whenStable();

    expect(dialog().open).toBeTrue();
    expect(host.closeRequests).toBe(0);
  });

  it('exposes an overlay host inside the dialog for floating panels', async () => {
    await openDialog();
    const overlayHost = el().querySelector('.wf-dialog-overlay-host') as HTMLElement;
    expect(overlayHost.parentElement).toBe(dialog());
    expect(getComputedStyle(overlayHost).position).toBe('fixed');
    expect(el().querySelector('#host-ref')?.textContent).toBe('wf-dialog-overlay-host');
  });

  it('renders no toast without a MessageService', async () => {
    await openDialog();
    expect(dialog().querySelector('p-toast')).toBeNull();
  });
});

describe('WfDialog toast mirror', () => {
  it('renders its own p-toast while open when the page has a MessageService', async () => {
    TestBed.configureTestingModule({ providers: [MessageService] });
    const fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
    const dialog = () => fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;

    expect(dialog().querySelector('p-toast')).toBeNull();
    fixture.componentInstance.open.set(true);
    await fixture.whenStable();
    expect(dialog().querySelector('p-toast')).not.toBeNull();

    dialog().close();
    fixture.destroy();
    fixture.nativeElement.remove();
  });
});
