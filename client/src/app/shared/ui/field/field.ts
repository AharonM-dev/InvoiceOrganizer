import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  booleanAttribute,
  computed,
  inject,
  input,
} from '@angular/core';
import { Chip } from '../chip/chip';

let nextId = 0;

/**
 * A form field (D-24 a; spec §4.3): the label, a hint beside it ("לא חובה"), a mark ("מהמסמך" /
 * "תוקן ידנית", as an `app-chip`), the control, and under it a help line, the error and any
 * warnings. The control is projected and carries `appFieldControl`, which gives it the field's
 * id (so the label points at it) and `aria-describedby` for the hint, the mark, the help, the
 * error and the warnings, in that order, so a screen reader reads them with the field. An error
 * also sets `aria-invalid`; a warning marks the control `.is-warned` (amber ring, never blocking).
 *
 * `group`: a field made of several controls (a supplier and its ח.פ., the lines). The host becomes
 * a `role="group"` named by the label, and the description goes on the group.
 *
 * Text arrives ready to show: the field knows no wording.
 */
@Component({
  selector: 'app-field',
  imports: [Chip],
  template: `
    <div class="field-head">
      @if (group()) {
        <span class="field-label" [id]="labelId">{{ label() }}</span>
      } @else {
        <label class="field-label" [id]="labelId" [attr.for]="controlId()">{{ label() }}</label>
      }
      @if (hint()) {
        <span class="field-hint" [id]="hintId">{{ hint() }}</span>
      }
      @if (mark()) {
        <app-chip class="field-mark" [id]="markId" [icon]="markIcon()" [attr.title]="mark()"
          ><span class="field-mark-text">{{ mark() }}</span></app-chip
        >
      }
    </div>
    <ng-content />
    @if (help()) {
      <p class="field-help" [id]="helpId">{{ help() }}</p>
    }
    @if (error()) {
      <p class="field-error" [id]="errorId">
        <i class="pi pi-exclamation-circle" aria-hidden="true"></i><span>{{ error() }}</span>
      </p>
    }
    @for (warning of warnings(); track $index) {
      <p class="field-warning" [id]="warningId($index)">
        <i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>{{ warning }}</span>
      </p>
    }
  `,
  styleUrl: './field.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.role]': "group() ? 'group' : null",
    '[attr.aria-labelledby]': 'group() ? labelId : null',
    '[attr.aria-describedby]': 'group() ? describedBy() : null',
    '[class.has-error]': '!!error()',
    '[class.has-warning]': 'warnings().length > 0',
  },
})
export class Field {
  readonly label = input.required<string>();
  /** Beside the label, e.g. "לא חובה". */
  readonly hint = input('');
  /** The mark word, e.g. "מהמסמך"; none when empty. */
  readonly mark = input('');
  /** A PrimeIcons class for the mark, e.g. `pi-pencil`. */
  readonly markIcon = input('');
  /** Under the control, e.g. a format hint. */
  readonly help = input('');
  readonly error = input('');
  readonly warnings = input<readonly string[]>([]);
  /** Several controls in one field: a `role="group"`, not a `<label>`. */
  readonly group = input(false, { transform: booleanAttribute });
  /** The control's id; one is made up when not given. */
  readonly id = input<string>('');

  private readonly n = ++nextId;
  /** For a control that can't take the label's `for`, e.g. a p-select (`ariaLabelledBy`). */
  readonly labelId = `app-field-${this.n}-label`;
  protected readonly hintId = `app-field-${this.n}-hint`;
  protected readonly markId = `app-field-${this.n}-mark`;
  protected readonly helpId = `app-field-${this.n}-help`;
  protected readonly errorId = `app-field-${this.n}-error`;

  readonly controlId = computed(() => this.id() || `app-field-${this.n}-control`);

  /** The ids that describe the control, in reading order; null with none. */
  readonly describedBy = computed(() => {
    const ids = [
      this.hint() ? this.hintId : '',
      this.mark() ? this.markId : '',
      this.help() ? this.helpId : '',
      this.error() ? this.errorId : '',
      ...this.warnings().map((_, i) => this.warningId(i)),
    ].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  });

  protected warningId(index: number): string {
    return `app-field-${this.n}-warning-${index}`;
  }
}

/**
 * The control of an `app-field`: an input, select or textarea. Takes the field's id and
 * description. In a `group` field, mark only a control that has no label of its own, if any.
 */
@Directive({
  selector: '[appFieldControl]',
  host: {
    '[id]': 'field.controlId()',
    '[attr.aria-describedby]': 'field.group() ? null : field.describedBy()',
    '[attr.aria-invalid]': "field.error() ? 'true' : null",
    '[class.is-warned]': 'field.warnings().length > 0',
  },
})
export class FieldControl {
  protected readonly field = inject(Field);
}
