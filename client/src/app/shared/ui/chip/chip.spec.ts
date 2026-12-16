import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Chip } from './chip';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip],
  template: `<app-chip icon="pi-pencil">תוקן ידנית</app-chip><app-chip>מהמסמך</app-chip>`,
})
class Host {}

describe('Chip', () => {
  it('shows the word, with a decorative icon when one is given', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const [withIcon, plain] = fixture.nativeElement.querySelectorAll('app-chip');

    expect(withIcon.textContent.trim()).toBe('תוקן ידנית');
    expect(withIcon.querySelector('i').getAttribute('aria-hidden')).toBe('true');
    expect(withIcon.querySelector('i').classList).toContain('pi-pencil');
    expect(plain.querySelector('i')).toBeNull();
  });
});
