import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { Select } from 'primeng/select';
import { Toast } from 'primeng/toast';
import { AppPreset, CSS_LAYER_ORDER } from './app-preset';

// Each PrimeNG component makes PrimeNG inject its theme styles (and its component tokens) into
// <head>. p-select and p-toast carry the component tokens checked below.
@Component({ imports: [Select, Toast], template: '<p-select /><p-toast />' })
class PrimeNgHost {}

describe('AppPreset', () => {
  const html = document.documentElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        MessageService,
        providePrimeNG({
          theme: {
            preset: AppPreset,
            options: {
              darkModeSelector: 'none',
              cssLayer: { name: 'primeng', order: CSS_LAYER_ORDER.join(', ') },
            },
          },
        }),
      ],
    });
    const fixture = TestBed.createComponent(PrimeNgHost);
    await fixture.whenStable();
  });

  /** The colour a custom property paints, as the browser resolves it (rgb()). */
  function paintedColor(variable: string): string {
    const probe = document.createElement('span');
    probe.style.color = `var(${variable})`;
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }

  it('resolves --p-primary-color to --wf-accent', () => {
    expect(getComputedStyle(html).getPropertyValue('--wf-accent').trim()).not.toBe('');
    expect(paintedColor('--p-primary-color')).toBe(paintedColor('--wf-accent'));
  });

  it('resolves the form field background to --wf-field-bg', () => {
    expect(paintedColor('--p-form-field-background')).toBe(paintedColor('--wf-field-bg'));
  });

  it('maps the select option and toast component tokens to --wf-*', () => {
    expect(paintedColor('--p-select-option-color')).toBe(paintedColor('--wf-text-secondary'));
    expect(paintedColor('--p-select-option-selected-background')).toBe(
      paintedColor('--wf-surface-2'),
    );
    expect(paintedColor('--p-toast-success-background')).toBe(paintedColor('--wf-surface'));
    expect(paintedColor('--p-toast-error-border-color')).toBe(paintedColor('--wf-danger-dim'));
  });

  it('emits no dark colour scheme, so the OS colour scheme changes nothing', () => {
    const rules = (list: CSSRuleList): CSSRule[] =>
      Array.from(list).flatMap((rule) =>
        'cssRules' in rule ? [rule, ...rules((rule as CSSGroupingRule).cssRules)] : [rule],
      );
    const media = Array.from(document.styleSheets)
      .flatMap((sheet) => rules(sheet.cssRules))
      .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule)
      .map((rule) => rule.conditionText);

    expect(media.filter((condition) => condition.includes('prefers-color-scheme'))).toEqual([]);
  });

  it('is declared in the same layer order by PrimeNG and by styles/index.css', () => {
    const layerStatements = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .filter((rule): rule is CSSLayerStatementRule => rule instanceof CSSLayerStatementRule)
      .map((rule) => Array.from(rule.nameList));

    // One from the global stylesheet, one from the PrimeNG theme.
    expect(layerStatements.length).toBeGreaterThanOrEqual(2);
    for (const names of layerStatements) {
      expect(names).toEqual([...CSS_LAYER_ORDER]);
    }
  });
});
