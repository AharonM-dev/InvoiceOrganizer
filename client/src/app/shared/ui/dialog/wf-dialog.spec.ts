import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { COPY } from '../../../core/copy/he';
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
    expect(closeButton()?.getAttribute('aria-label')).toBe('סגור');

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

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WfDialog],
  template: `
    <div dir="rtl">
      <wf-dialog
        [open]="open()"
        [busy]="busy()"
        [variant]="variant()"
        width="300px"
        (closeRequest)="onCloseRequest()"
      >
        <span wfDialogHeader id="rich-title">Vendor <span>#42</span></span>
        <button type="button" id="tool">Zoom</button>
      </wf-dialog>
    </div>
  `,
})
class SheetHostComponent {
  readonly open = signal(false);
  readonly busy = signal(false);
  readonly variant = signal<'modal' | 'sheet'>('sheet');
  closeRequests = 0;
  onCloseRequest(): void {
    this.closeRequests++;
    this.open.set(false);
  }
}

describe('WfDialog variant="sheet"', () => {
  let fixture: ComponentFixture<SheetHostComponent>;
  let host: SheetHostComponent;
  const el = () => fixture.nativeElement as HTMLElement;
  const dialog = () => el().querySelector('dialog.wf-dialog') as HTMLDialogElement;

  async function openSheet(): Promise<void> {
    host.open.set(true);
    await fixture.whenStable();
    // Jump to the end of the slide-in, so the box is where it rests.
    dialog()
      .getAnimations({ subtree: true })
      .forEach((a) => a.finish());
  }

  /** A pointer press and click at (x, y); on the backdrop the target is the dialog itself. */
  function clickAt(down: { x: number; y: number }, up = down): void {
    const at = (p: { x: number; y: number }) => ({
      bubbles: true,
      cancelable: true,
      clientX: p.x,
      clientY: p.y,
    });
    dialog().dispatchEvent(new PointerEvent('pointerdown', at(down)));
    dialog().dispatchEvent(new MouseEvent('click', at(up)));
  }
  const backdropPoint = () => ({ x: dialog().getBoundingClientRect().right + 50, y: 100 });
  const insidePoint = () => ({ x: dialog().getBoundingClientRect().left + 20, y: 100 });

  beforeEach(async () => {
    fixture = TestBed.createComponent(SheetHostComponent);
    host = fixture.componentInstance;
    document.body.appendChild(el());
    await fixture.whenStable();
  });

  afterEach(() => {
    if (dialog().open) dialog().close();
    fixture.destroy();
    el().remove();
  });

  it('opens as a modal, full height at the inline-end edge (the left in RTL)', async () => {
    await openSheet();
    expect(dialog().matches(':modal')).toBeTrue();
    expect(dialog().classList).toContain('wf-dialog-sheet');

    const box = dialog().getBoundingClientRect();
    expect(box.left).toBe(0);
    expect(box.top).toBe(0);
    expect(box.width).toBe(300);
    expect(box.height).toBe(window.innerHeight);
    expect(getComputedStyle(dialog()).transform).toBe('none');
  });

  it('puts the wfDialogHeader content in the title and focuses the close button', async () => {
    await openSheet();
    const title = el().querySelector(`#${dialog().getAttribute('aria-labelledby')}`);
    expect(title?.querySelector('#rich-title')).not.toBeNull();
    expect(title?.textContent?.trim()).toBe('Vendor #42');
    expect(document.activeElement?.classList).toContain('wf-dialog-close');
  });

  it('asks to close on a click on the backdrop, not on one inside', async () => {
    await openSheet();
    clickAt(insidePoint());
    await fixture.whenStable();
    expect(host.closeRequests).toBe(0);

    clickAt(backdropPoint());
    await fixture.whenStable();
    expect(host.closeRequests).toBe(1);
    expect(dialog().open).toBeFalse();
  });

  it('stays open when a press inside ends on the backdrop (a dragged selection)', async () => {
    await openSheet();
    clickAt(insidePoint(), backdropPoint());
    await fixture.whenStable();
    expect(host.closeRequests).toBe(0);
  });

  it('ignores a backdrop click while busy', async () => {
    await openSheet();
    host.busy.set(true);
    await fixture.whenStable();
    clickAt(backdropPoint());
    await fixture.whenStable();
    expect(host.closeRequests).toBe(0);
    expect(dialog().open).toBeTrue();
  });

  it('keeps the modal variant open on a backdrop click (like p-dialog)', async () => {
    host.variant.set('modal');
    await openSheet();
    clickAt({ x: 5, y: 5 });
    await fixture.whenStable();
    expect(host.closeRequests).toBe(0);
    expect(dialog().open).toBeTrue();
  });
});

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WfDialog],
  template: `
    <wf-dialog header="Default" />
    <wf-dialog header="Own" closeLabel="סגור את החלון" />
  `,
})
class CloseLabelHostComponent {}

describe('WfDialog close label', () => {
  it('names the close button from the copy module, unless the caller passes its own', async () => {
    // The close button renders while the dialog is closed too, so neither needs to open.
    const fixture = TestBed.createComponent(CloseLabelHostComponent);
    await fixture.whenStable();
    const [byDefault, own] = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.wf-dialog-close'),
    );
    expect(byDefault.getAttribute('aria-label')).toBe(COPY.common.dismiss);
    expect(own.getAttribute('aria-label')).toBe('סגור את החלון');
    fixture.destroy();
  });
});
