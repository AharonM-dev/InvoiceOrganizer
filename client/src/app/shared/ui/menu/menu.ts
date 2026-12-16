import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  ElementRef,
  afterRenderEffect,
  contentChildren,
  inject,
  input,
  signal,
} from '@angular/core';

let nextId = 0;

/** An item of an `app-menu`: a button or a link. Choosing it closes the menu. */
@Directive({
  selector: '[appMenuItem]',
  host: {
    role: 'menuitem',
    tabindex: '-1',
    class: 'wf-menu-item',
    '(click)': 'onClick()',
  },
})
export class MenuItem {
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  // Menu is declared below: fine here, inject() runs when an item is created.
  private readonly menu = inject(Menu);

  protected onClick(): void {
    this.menu.close();
  }
}

/** Content above the items of an `app-menu` (e.g. the user's name and email); not an item. */
@Directive({
  selector: '[appMenuHeader]',
  host: { class: 'wf-menu-header' },
})
export class MenuHeader {}

/**
 * A popup menu under its trigger, for tablet and desktop (spec §3; B3 §9: "a floating menu by the
 * button, closed by Esc and by a click outside"). The phone uses a bottom sheet instead.
 *
 * Placement is CSS only: the host is `position: absolute` under the nearest positioned ancestor,
 * aligned to its inline-end edge (the left in RTL). Wrap the trigger and the menu in an element
 * with `position: relative`.
 *
 * Keyboard (WAI-ARIA menu button): opening focuses the first item (ArrowUp on the trigger: the
 * last); ArrowUp / ArrowDown / Home / End move between items; Esc closes and returns focus to the
 * trigger; Tab closes and lets focus move on. A click on an item, or outside the menu, closes it.
 *
 * Content: an element with `appMenuHeader` goes above the items (e.g. the user's name), outside
 * the `role="menu"` list; every `appMenuItem` is an item.
 *
 * The trigger binds `aria-haspopup="menu"`, `[attr.aria-expanded]="menu.isOpen()"`,
 * `[attr.aria-controls]="menu.id"` and calls `toggle(trigger)` / `onTriggerKeydown(event, trigger)`.
 */
@Component({
  selector: 'app-menu',
  template: `
    <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- keydown bubbles up from the focused item (roving focus, WAI-ARIA menu); the panel itself takes no focus -->
    <div class="wf-menu-panel" [id]="id" [hidden]="!isOpen()" (keydown)="onKeydown($event)">
      <ng-content select="[appMenuHeader]" />
      <div class="wf-menu-list" role="menu" [attr.aria-label]="label() || null">
        <ng-content />
      </div>
    </div>
  `,
  styleUrl: './menu.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
})
export class Menu {
  /** Accessible name of the list of items. */
  readonly label = input<string>('');

  readonly id = `app-menu-${++nextId}`;
  readonly isOpen = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly items = contentChildren(MenuItem, { descendants: true });
  private trigger: HTMLElement | null = null;
  /** Which item to focus once the panel is rendered open. */
  private pendingFocus: 'first' | 'last' | null = null;

  constructor() {
    afterRenderEffect(() => {
      if (!this.isOpen() || !this.pendingFocus) return;
      const items = this.itemElements();
      (this.pendingFocus === 'first' ? items[0] : items.at(-1))?.focus();
      this.pendingFocus = null;
    });
  }

  open(trigger: HTMLElement, focus: 'first' | 'last' = 'first'): void {
    this.trigger = trigger;
    this.pendingFocus = focus;
    this.isOpen.set(true);
  }

  /** Closes the menu; by default focus goes back to the trigger (Esc, an item chosen). */
  close(restoreFocus = true): void {
    if (!this.isOpen()) return;
    this.isOpen.set(false);
    this.pendingFocus = null;
    if (restoreFocus) this.trigger?.focus();
  }

  toggle(trigger: HTMLElement): void {
    if (this.isOpen()) this.close();
    else this.open(trigger);
  }

  /** ArrowDown / ArrowUp on the trigger open the menu on the first / last item. */
  onTriggerKeydown(event: KeyboardEvent, trigger: HTMLElement): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    this.open(trigger, event.key === 'ArrowDown' ? 'first' : 'last');
  }

  protected onKeydown(event: KeyboardEvent): void {
    const items = this.itemElements();
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    switch (event.key) {
      case 'ArrowDown':
        next = items[(index + 1) % items.length];
        break;
      case 'ArrowUp':
        next = items[(index - 1 + items.length) % items.length];
        break;
      case 'Home':
        next = items[0];
        break;
      case 'End':
        next = items.at(-1);
        break;
      case 'Escape':
        event.preventDefault();
        // Handled here: a page-level Esc handler (a dialog) must not see it.
        event.stopPropagation();
        this.close();
        return;
      case 'Tab':
        this.close(false);
        return;
      default:
        return;
    }
    event.preventDefault();
    next?.focus();
  }

  protected onDocumentPointerDown(event: PointerEvent): void {
    if (!this.isOpen()) return;
    const target = event.target as Node | null;
    if (target && (this.host.nativeElement.contains(target) || this.trigger?.contains(target))) {
      return;
    }
    this.close(false);
  }

  /** The items that can take focus now (a hidden one, e.g. a device-only item, is skipped). */
  private itemElements(): HTMLElement[] {
    return this.items()
      .map((item) => item.element)
      .filter((el) => el.getClientRects().length > 0);
  }
}
