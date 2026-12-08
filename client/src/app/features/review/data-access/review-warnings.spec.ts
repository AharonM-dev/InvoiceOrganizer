import { classifyWarnings } from './review-warnings';

describe('classifyWarnings', () => {
  it('returns empty groups for no warnings', () => {
    expect(classifyWarnings([])).toEqual({ date: [], supplier: [], items: [], totals: [], other: [] });
  });

  it('drops per-line and sum-of-lines warnings, which the screen re-checks live', () => {
    const result = classifyWarnings([
      'שורה 2: מחיר × כמות אינו תואם לסכום השורה',
      'סכום השורות אינו תואם לסך החשבונית',
    ]);

    expect(result).toEqual({ date: [], supplier: [], items: [], totals: [], other: [] });
  });

  it('keeps a "שורה" warning that is not the "שורה N:" pattern', () => {
    expect(classifyWarnings(['שורה ללא מספר']).other).toEqual(['שורה ללא מספר']);
  });

  it('groups supplier warnings by ח.פ or ע.מ', () => {
    const result = classifyWarnings(['ח.פ אינו תקין', 'מספר ע.מ חסר']);

    expect(result.supplier).toEqual(['ח.פ אינו תקין', 'מספר ע.מ חסר']);
  });

  it('groups date warnings', () => {
    expect(classifyWarnings(['תאריך החשבונית עתידי']).date).toEqual(['תאריך החשבונית עתידי']);
  });

  it('groups item warnings', () => {
    expect(classifyWarnings(['לא זוהו פריטים']).items).toEqual(['לא זוהו פריטים']);
  });

  it('groups totals warnings by מע״מ or סך החשבונית', () => {
    const result = classifyWarnings(['סכום המע״מ חריג', 'סך החשבונית חסר']);

    expect(result.totals).toEqual(['סכום המע״מ חריג', 'סך החשבונית חסר']);
  });

  it('puts anything else under other', () => {
    expect(classifyWarnings(['איכות הסריקה נמוכה']).other).toEqual(['איכות הסריקה נמוכה']);
  });

  it('checks supplier before date when a warning matches both', () => {
    const result = classifyWarnings(['ח.פ ותאריך חסרים']);

    expect(result.supplier).toEqual(['ח.פ ותאריך חסרים']);
    expect(result.date).toEqual([]);
  });

  it('keeps the original order within a group', () => {
    const result = classifyWarnings(['תאריך א', 'פריטים', 'תאריך ב']);

    expect(result.date).toEqual(['תאריך א', 'תאריך ב']);
    expect(result.items).toEqual(['פריטים']);
  });
});
