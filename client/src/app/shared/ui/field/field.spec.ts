import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Field, FieldControl } from './field';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Field, FieldControl],
  template: `
    <app-field
      label="מספר חשבונית"
      [hint]="hint()"
      [mark]="mark()"
      markIcon="pi-file"
      [help]="help()"
      [error]="error()"
      [warnings]="warnings()"
    >
      <input appFieldControl class="wf-input" />
    </app-field>
    <app-field label="פריטים" group hint="לא חובה" [warnings]="['שורה 1 לא תואמת']">
      <input aria-label="שם פריט" />
    </app-field>
  `,
})
class Host {
  readonly hint = signal('');
  readonly mark = signal('');
  readonly help = signal('');
  readonly error = signal('');
  readonly warnings = signal<string[]>([]);
}

describe('Field', () => {
  function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const [single, group] = Array.from(el.querySelectorAll('app-field')) as HTMLElement[];
    return { fixture, host: fixture.componentInstance, single, group };
  }

  const textOf = (root: HTMLElement, ids: string | null) =>
    (ids ?? '')
      .split(' ')
      .filter(Boolean)
      .map((id) => root.querySelector(`#${id}`)?.textContent?.trim());

  it('labels the control and describes it by nothing while there is nothing to say', () => {
    const { single } = render();
    const input = single.querySelector('input')!;
    const label = single.querySelector('label')!;

    expect(label.getAttribute('for')).toBe(input.id);
    expect(input.id).toBeTruthy();
    expect(input.hasAttribute('aria-describedby')).toBeFalse();
    expect(input.hasAttribute('aria-invalid')).toBeFalse();
  });

  it('describes the control by its hint, mark, help, error and warnings, in that order', () => {
    const { fixture, host, single } = render();
    host.hint.set('לא חובה');
    host.mark.set('מהמסמך');
    host.help.set('9 ספרות');
    host.error.set('חסר');
    host.warnings.set(['כדאי לבדוק']);
    fixture.detectChanges();
    const input = single.querySelector('input')!;

    expect(textOf(single, input.getAttribute('aria-describedby'))).toEqual([
      'לא חובה',
      'מהמסמך',
      '9 ספרות',
      'חסר',
      'כדאי לבדוק',
    ]);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.classList).toContain('is-warned');
  });

  it('makes a group field a named group, described on the group', () => {
    const { group } = render();

    expect(group.getAttribute('role')).toBe('group');
    expect(group.querySelector(`#${group.getAttribute('aria-labelledby')}`)?.textContent).toBe(
      'פריטים',
    );
    expect(textOf(group, group.getAttribute('aria-describedby'))).toEqual([
      'לא חובה',
      'שורה 1 לא תואמת',
    ]);
    expect(group.querySelector('label')).toBeNull();
  });
});
