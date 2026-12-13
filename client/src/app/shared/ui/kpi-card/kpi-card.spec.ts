import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { KpiCard } from './kpi-card';

describe('KpiCard (app-kpi-card)', () => {
  let fixture: ComponentFixture<KpiCard>;
  const el = () => fixture.nativeElement as HTMLElement;
  const value = () => el().querySelector('.kpi-card-value') as HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(KpiCard);
    fixture.componentRef.setInput('label', 'סה"כ הוצאות');
    fixture.componentRef.setInput('value', '₪1,234');
    await fixture.whenStable();
  });

  it('renders the label and the value on a surface card', () => {
    expect(el().classList).toContain('wf-surface');
    expect(el().querySelector('.wf-mono')?.textContent).toBe('סה"כ הוצאות');
    expect(value().textContent?.trim()).toBe('₪1,234');
  });

  it('shows a number value with tabular figures by default, and a text value without', async () => {
    expect(value().classList).toContain('wf-num');
    expect(value().getAttribute('data-kind')).toBe('number');

    fixture.componentRef.setInput('kind', 'text');
    await fixture.whenStable();
    expect(value().classList).not.toContain('wf-num');
    expect(value().getAttribute('data-kind')).toBe('text');
  });

  it('reflects the tone on the value', async () => {
    expect(value().getAttribute('data-tone')).toBe('default');
    fixture.componentRef.setInput('tone', 'danger');
    await fixture.whenStable();
    expect(value().getAttribute('data-tone')).toBe('danger');
  });

  it('renders the sub-line only when one is given', async () => {
    expect(el().querySelector('.kpi-card-sub')).toBeNull();
    fixture.componentRef.setInput('sub', 'דצמבר 2026');
    await fixture.whenStable();
    expect(el().querySelector('.kpi-card-sub')?.textContent).toBe('דצמבר 2026');
  });

  it('renders an empty value when there is none', async () => {
    fixture.componentRef.setInput('value', null);
    await fixture.whenStable();
    expect(value().textContent?.trim()).toBe('');
  });
});

@Component({
  imports: [KpiCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-kpi-card label="יתרת תקציב" value="—" sub="sub">
      <a class="wf-tag" href="/settings">הגדר תקציב</a>
    </app-kpi-card>
  `,
})
class HostWithSlot {}

describe('KpiCard projected content', () => {
  it('places the projected tag between the value and the sub-line', async () => {
    const fixture = TestBed.createComponent(HostWithSlot);
    await fixture.whenStable();
    const card = (fixture.nativeElement as HTMLElement).querySelector('app-kpi-card')!;
    const order = Array.from(card.children).map((c) => c.className.split(' ')[0]);
    expect(order).toEqual(['wf-mono', 'kpi-card-value', 'kpi-card-slot', 'kpi-card-sub']);
    expect(card.querySelector('.kpi-card-slot > a.wf-tag')?.textContent).toBe('הגדר תקציב');
  });
});
