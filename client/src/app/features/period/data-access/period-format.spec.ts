import { COPY } from '../../../core/copy/he';
import {
  comparisonPercent,
  dayMonth,
  daysBetween,
  formatIls,
  formatIlsSigned,
  inPeriod,
  isYmd,
  localDateOf,
  periodLabel,
  periodShortLabel,
  pickerDetail,
  splitIls,
  waitingName,
} from './period-format';
import { period, waitingItem } from './period.testing';

describe('period-format', () => {
  it('names a one-month period in full and a two-month one short', () => {
    expect(periodLabel('2026-10-01', '2026-10-31')).toBe('אוקטובר 2026');
    expect(periodLabel('2026-11-01', '2026-12-31')).toBe('נוב–דצמ 2026');
    expect(periodLabel('2026-12-01', '2027-01-31')).toBe('דצמ 2026–ינו 2027');
    expect(periodShortLabel('2026-11-01', '2026-12-31')).toBe('נוב–דצמ');
    expect(periodShortLabel('2026-10-01', '2026-10-31')).toBe('אוק');
  });

  it('accepts only real yyyy-MM-dd dates (the ?period= parameter)', () => {
    expect(isYmd('2026-10-01')).toBeTrue();
    expect(isYmd('2026-02-30')).toBeFalse();
    expect(isYmd('2026-10-1')).toBeFalse();
    expect(isYmd('october')).toBeFalse();
    expect(isYmd('')).toBeFalse();
    expect(isYmd(null)).toBeFalse();
  });

  it('counts the days left: the first and the last day of a period', () => {
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30);
    expect(daysBetween('2026-12-30', '2026-12-31')).toBe(1);
    expect(daysBetween('2026-12-31', '2026-12-31')).toBe(0);
    // Across the switch to summer time, still whole days.
    expect(daysBetween('2027-03-01', '2027-04-30')).toBe(60);
  });

  it('reads the export time as a local date and writes day/month', () => {
    expect(dayMonth('2026-11-12')).toBe('12/11');
    expect(localDateOf('2026-11-12T10:00:00Z')).toBe('2026-11-12');
  });

  it('knows which dates fall in a period, ends included', () => {
    const p = period();
    expect(inPeriod('2026-12-01', p)).toBeTrue();
    expect(inPeriod('2026-12-31', p)).toBeTrue();
    expect(inPeriod('2026-11-30', p)).toBeFalse();
    expect(inPeriod('2027-01-01', p)).toBeFalse();
  });

  it('formats shekels, never "-₪0.00", and signs a difference', () => {
    expect(formatIls(1234567.89)).toBe('₪1,234,567.89');
    expect(formatIls(-0)).toBe('₪0.00');
    expect(formatIls(-0.001)).toBe('₪0.00');
    expect(formatIlsSigned(9)).toBe('‎+₪9.00');
    expect(formatIlsSigned(-9)).toBe('‎−₪9.00');
    expect(splitIls(2183.75)).toEqual({ whole: '₪2,183', agorot: '.75' });
  });

  it('names a waiting row by supplier, else by what the file is', () => {
    expect(waitingName(waitingItem())).toBe('ספק לדוגמה בע״מ');
    expect(waitingName(waitingItem({ supplierName: null, fileType: 'pdf' }))).toBe(
      COPY.waiting.pdf,
    );
    expect(waitingName(waitingItem({ supplierName: '  ', fileType: 'jpg' }))).toBe(
      COPY.waiting.image,
    );
    expect(waitingName(waitingItem({ supplierName: null, fileType: '' }))).toBe(
      COPY.waiting.document,
    );
  });

  it('shows each period in the picker with its count and state', () => {
    expect(pickerDetail(period({ state: 'ready', invoiceCount: 16 }))).toBe(
      '16 חשבוניות · מוכנה לייצוא',
    );
    expect(pickerDetail(period({ state: 'sent', invoiceCount: 1 }))).toBe(
      'חשבונית אחת · נשלחה לרו״ח',
    );
    expect(pickerDetail(period({ state: 'no-invoices', invoiceCount: 0 }))).toBe(
      COPY.period.noInvoices,
    );
  });

  it('compares with the average, and says when there is nothing to compare with', () => {
    expect(comparisonPercent(1120, 1000)).toBe(12);
    expect(comparisonPercent(920, 1000)).toBe(-8);
    expect(comparisonPercent(100, null)).toBeNull();
    expect(comparisonPercent(100, 0)).toBeNull();
    const sentence = COPY.period.comparison.sentence;
    expect(sentence(12, 5, true)).toBe('‎+12% מהממוצע של 5 התקופות הקודמות, באותו מספר ימים');
    expect(sentence(-8, 1, false)).toBe('‎−8% מהתקופה הקודמת');
    expect(sentence(0, 3, false)).toBe('כמו הממוצע של 3 התקופות הקודמות');
  });
});
