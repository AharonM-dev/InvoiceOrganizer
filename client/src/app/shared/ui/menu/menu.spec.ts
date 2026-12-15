import { ChangeDetectionStrategy, Component, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Menu, MenuHeader, MenuItem } from './menu';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Menu, MenuItem, MenuHeader],
  template: `
    <button type="button" id="outside">outside</button>
    <span style="position: relative; display: inline-block">
      <button
        #trigger
        type="button"
        id="trigger"
        aria-haspopup="menu"
        [attr.aria-expanded]="menu.isOpen()"
        (click)="menu.toggle(trigger)"
        (keydown)="menu.onTriggerKeydown($event, trigger)"
      >
        open
      </button>
      <app-menu #menu label="Menu">
        <div appMenuHeader id="header">Name</div>
        <button appMenuItem type="button" id="one" (click)="chosen = 'one'">One</button>
        <button appMenuItem type="button" id="two">Two</button>
        <a appMenuItem href="#three" id="three">Three</a>
      </app-menu>
    </span>
  `,
})
class HostComponent {
  readonly menu = viewChild.required(Menu);
  chosen = '';
}

describe('Menu (app-menu)', () => {
  let fixture: ComponentFixture<HostComponent>;
  const el = () => fixture.nativeElement as HTMLElement;
  const byId = (id: string) => el().querySelector(`#${id}`) as HTMLElement;
  const panel = () => el().querySelector('.wf-menu-panel') as HTMLElement;
  const key = (target: Element, k: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(el());
    await fixture.whenStable();
  });

  afterEach(() => el().remove());

  async function openByClick(): Promise<void> {
    byId('trigger').focus();
    byId('trigger').click();
    await fixture.whenStable();
  }

  it('is closed at first, with items as menuitems and the header outside the menu role', () => {
    expect(panel().hidden).toBeTrue();
    const list = el().querySelector('[role="menu"]')!;
    expect(list.getAttribute('aria-label')).toBe('Menu');
    expect(list.querySelectorAll('[role="menuitem"]').length).toBe(3);
    expect(list.contains(byId('header'))).toBeFalse();
    expect(byId('one').getAttribute('tabindex')).toBe('-1');
  });

  it('opens on the first item, and the arrows, Home and End move between items', async () => {
    await openByClick();
    expect(panel().hidden).toBeFalse();
    expect(byId('trigger').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(byId('one'));

    key(byId('one'), 'ArrowDown');
    expect(document.activeElement).toBe(byId('two'));
    key(byId('two'), 'End');
    expect(document.activeElement).toBe(byId('three'));
    key(byId('three'), 'ArrowDown');
    expect(document.activeElement).toBe(byId('one'));
    key(byId('one'), 'ArrowUp');
    expect(document.activeElement).toBe(byId('three'));
    key(byId('three'), 'Home');
    expect(document.activeElement).toBe(byId('one'));
  });

  it('ArrowUp on the trigger opens on the last item', async () => {
    byId('trigger').focus();
    key(byId('trigger'), 'ArrowUp');
    await fixture.whenStable();
    expect(document.activeElement).toBe(byId('three'));
  });

  it('Esc closes and returns focus to the trigger, and does not reach the page', async () => {
    await openByClick();
    const pageEsc = jasmine.createSpy('page Esc');
    document.addEventListener('keydown', pageEsc);
    key(byId('one'), 'Escape');
    document.removeEventListener('keydown', pageEsc);
    await fixture.whenStable();

    expect(panel().hidden).toBeTrue();
    expect(document.activeElement).toBe(byId('trigger'));
    expect(byId('trigger').getAttribute('aria-expanded')).toBe('false');
    expect(pageEsc).not.toHaveBeenCalled();
  });

  it('choosing an item runs it, closes the menu and returns focus to the trigger', async () => {
    await openByClick();
    byId('one').click();
    await fixture.whenStable();
    expect(fixture.componentInstance.chosen).toBe('one');
    expect(panel().hidden).toBeTrue();
    expect(document.activeElement).toBe(byId('trigger'));
  });

  it('a press outside closes it without moving focus back', async () => {
    await openByClick();
    byId('outside').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await fixture.whenStable();
    expect(panel().hidden).toBeTrue();
    expect(document.activeElement).not.toBe(byId('trigger'));
  });

  it('a press on the trigger does not count as outside (the click toggles it)', async () => {
    await openByClick();
    byId('trigger').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await fixture.whenStable();
    expect(panel().hidden).toBeFalse();
  });

  it('Tab closes it and lets focus move on', async () => {
    await openByClick();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    byId('one').dispatchEvent(tab);
    await fixture.whenStable();
    expect(panel().hidden).toBeTrue();
    expect(tab.defaultPrevented).toBeFalse();
  });
});
