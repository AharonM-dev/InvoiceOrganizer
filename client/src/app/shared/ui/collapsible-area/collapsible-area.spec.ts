import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CollapsibleArea } from './collapsible-area';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CollapsibleArea],
  template: `
    @if (shown()) {
      <app-collapsible-area
        title="אזור"
        summary="שורת סיכום"
        [collapsible]="collapsible()"
        key="test-area"
      >
        <p class="content">תוכן</p>
      </app-collapsible-area>
    }
  `,
})
class Host {
  readonly collapsible = signal(true);
  readonly shown = signal(true);
}

describe('CollapsibleArea', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] }),
  );

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    return {
      fixture,
      toggle: () => el.querySelector<HTMLButtonElement>('h2 button'),
      panel: () => el.querySelector<HTMLElement>('.ca-panel')!,
    };
  }

  it('folds into a heading button with aria-expanded and aria-controls', async () => {
    const { fixture, toggle, panel } = await render();
    const button = toggle()!;
    expect(button.textContent).toContain('אזור');
    expect(button.textContent).toContain('שורת סיכום');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-controls')).toBe(panel().id);
    expect(panel().hidden).toBeTrue();

    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(panel().hidden).toBeFalse();
  });

  it('keeps the open state for the visit', async () => {
    const first = await render();
    first.toggle()!.click();
    await first.fixture.whenStable();
    first.fixture.componentInstance.shown.set(false);
    await first.fixture.whenStable();
    first.fixture.componentInstance.shown.set(true);
    await first.fixture.whenStable();
    expect(first.toggle()!.getAttribute('aria-expanded')).toBe('true');
  });

  it('not collapsible: a plain heading and the content always shown', async () => {
    const { fixture, toggle, panel } = await render();
    fixture.componentInstance.collapsible.set(false);
    await fixture.whenStable();
    expect(toggle()).toBeNull();
    expect(fixture.nativeElement.querySelector('h2').textContent).toContain('אזור');
    expect(panel().hidden).toBeFalse();
  });
});
