import {
  ChangeDetectionStrategy,
  Component,
  Injectable,
  computed,
  inject,
  input,
  linkedSignal,
} from '@angular/core';

let nextId = 0;

/** Which collapsible areas are open, by key, for as long as the app runs (one visit). */
@Injectable({ providedIn: 'root' })
export class CollapsibleMemory {
  private readonly open = new Map<string, boolean>();

  get(key: string): boolean | undefined {
    return this.open.get(key);
  }

  set(key: string, open: boolean): void {
    this.open.set(key, open);
  }
}

/**
 * An area of a screen with a title, which can fold into one row (spec §4.1: home's areas 3 and 4
 * on a phone, "56px rows with a summary, opening in place").
 *
 * - `collapsible` false: the title is a plain h2 and the content always shows (tablet, desktop).
 * - `collapsible` true: the h2 holds a button, at least 56px tall, with the title, a one-line
 *   `summary` and a chevron. It toggles the content in place and carries `aria-expanded` and
 *   `aria-controls`. Closed at first; with a `key`, the open or closed state is remembered for
 *   the visit (`CollapsibleMemory`), so coming back to the screen keeps it.
 *
 * The content is projected; the host has no card look of its own, so the caller places it.
 */
@Component({
  selector: 'app-collapsible-area',
  template: `
    @if (collapsible()) {
      <h2 class="ca-heading">
        <button
          type="button"
          class="ca-toggle"
          [attr.aria-expanded]="open()"
          [attr.aria-controls]="panelId"
          (click)="toggle()"
        >
          <span class="ca-text">
            <span class="ca-title">{{ title() }}</span>
            @if (summary()) {
              <span class="ca-summary">{{ summary() }}</span>
            }
          </span>
          <i class="pi pi-chevron-down ca-chevron" aria-hidden="true"></i>
        </button>
      </h2>
    } @else {
      <h2 class="ca-heading ca-static">
        {{ title() }}
        @if (titleNote()) {
          <span class="ca-note">{{ titleNote() }}</span>
        }
      </h2>
    }
    <div class="ca-panel" [id]="panelId" [hidden]="!shown()">
      <ng-content />
    </div>
  `,
  styleUrl: './collapsible-area.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-collapsible]': 'collapsible()',
    '[class.is-open]': 'shown()',
  },
})
export class CollapsibleArea {
  readonly title = input.required<string>();
  /** Muted text after the title, when it isn't collapsible (e.g. "(כל התקופות)"). */
  readonly titleNote = input('');
  /** One line beside the title of the folded row. */
  readonly summary = input('');
  readonly collapsible = input(false);
  /** Remembers the open state for the visit under this key. */
  readonly key = input('');

  private readonly memory = inject(CollapsibleMemory);
  protected readonly panelId = `app-collapsible-area-${++nextId}`;

  protected readonly open = linkedSignal(() => {
    const key = this.key();
    return key ? (this.memory.get(key) ?? false) : false;
  });
  protected readonly shown = computed(() => !this.collapsible() || this.open());

  protected toggle(): void {
    const next = !this.open();
    this.open.set(next);
    const key = this.key();
    if (key) this.memory.set(key, next);
  }
}
