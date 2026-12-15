import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { COPY } from '../../../core/copy/he';
import { BottomSheet } from './bottom-sheet';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BottomSheet],
  template: `
    <button type="button" id="trigger" (click)="open.set(true)">open</button>
    <app-bottom-sheet [open]="open()" label="Sheet" (closeRequest)="onCloseRequest()">
      <button type="button" class="wf-sheet-action" id="first">First</button>
      <button type="button" class="wf-sheet-action" id="second">Second</button>
    </app-bottom-sheet>
  `,
})
class HostComponent {
  readonly open = signal(false);
  closeRequests = 0;
  onCloseRequest(): void {
    this.closeRequests++;
    this.open.set(false);
  }
}

describe('BottomSheet (app-bottom-sheet)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const el = () => fixture.nativeElement as HTMLElement;
  const dialog = () => el().querySelector('dialog.wf-sheet') as HTMLDialogElement;
  const byId = (id: string) => el().querySelector(`#${id}`) as HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    document.body.appendChild(el());
    await fixture.whenStable();
  });

  afterEach(() => {
    if (dialog().open) dialog().close();
    el().remove();
  });

  async function open(): Promise<void> {
    byId('trigger').focus();
    byId('trigger').click();
    await fixture.whenStable();
  }

  it('opens as a modal dialog named by its label, focus on the first row', async () => {
    expect(dialog().open).toBeFalse();
    await open();
    expect(dialog().open).toBeTrue();
    expect(dialog().matches(':modal')).toBeTrue();
    expect(dialog().getAttribute('aria-label')).toBe('Sheet');
    expect(document.activeElement).toBe(byId('first'));
  });

  it('Esc asks to close; closing returns focus to the opener', async () => {
    await open();
    byId('first').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    expect(host.closeRequests).toBe(1);
    expect(dialog().open).toBeFalse();
    expect(document.activeElement).toBe(byId('trigger'));
  });

  it('a click on the backdrop asks to close; a click inside does not', async () => {
    await open();
    const box = dialog().getBoundingClientRect();
    const inside = { clientX: box.left + 10, clientY: box.top + 10, bubbles: true };
    dialog().dispatchEvent(new PointerEvent('pointerdown', inside));
    dialog().dispatchEvent(new MouseEvent('click', inside));
    expect(host.closeRequests).toBe(0);

    const above = { clientX: box.left + 10, clientY: box.top - 20, bubbles: true };
    dialog().dispatchEvent(new PointerEvent('pointerdown', above));
    dialog().dispatchEvent(new MouseEvent('click', above));
    expect(host.closeRequests).toBe(1);
  });

  it('has a close button for screen readers, last in the focus order', async () => {
    await open();
    const close = el().querySelector('.wf-sheet-close') as HTMLButtonElement;
    expect(close.getAttribute('aria-label')).toBe(COPY.common.dismiss);
    expect(close.getAttribute('aria-label')).toBe('סגור');
    const stops = Array.from(dialog().querySelectorAll('button'));
    expect(stops.at(-1)).toBe(close);
    close.click();
    await fixture.whenStable();
    expect(host.closeRequests).toBe(1);
  });
});
