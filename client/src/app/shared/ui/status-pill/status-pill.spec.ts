import { ChangeDetectionStrategy, Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StatusPill } from './status-pill';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StatusPill],
  template: `
    <app-status-pill tone="warn">2 דברים לבדוק</app-status-pill>
    <app-status-pill tone="neutral" icon="pi-clock">בקריאה</app-status-pill>
  `,
})
class Host {}

describe('StatusPill', () => {
  it('is an icon and a word; the icon is hidden, the word is read (Q-05)', async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const [warn, reading] = fixture.nativeElement.querySelectorAll('app-status-pill');

    expect(warn.getAttribute('data-tone')).toBe('warn');
    expect(warn.textContent.trim()).toBe('2 דברים לבדוק');
    expect(warn.querySelector('i').getAttribute('aria-hidden')).toBe('true');
    expect(warn.querySelector('i').classList).toContain('pi-exclamation-triangle');

    expect(reading.querySelector('i').classList).toContain('pi-clock');
    expect(getComputedStyle(warn).color).not.toBe(getComputedStyle(reading).color);
  });
});
