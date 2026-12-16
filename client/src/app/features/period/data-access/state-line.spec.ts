import { period, waitingItem } from './period.testing';
import { changeParts, firstToReview, stateLine } from './state-line';

const TODAY = '2026-12-08';

describe('stateLine (spec §5.2)', () => {
  it('open with items waiting: "לבדיקה (N)" opens the first one dated in the period', () => {
    const waiting = [
      waitingItem({ id: 9, date: '2026-11-20' }), // another period
      waitingItem({ id: 8, status: 'reading', estimatedTotal: null }),
      waitingItem({ id: 7 }),
      waitingItem({ id: 6 }),
    ];
    const line = stateLine(period({ pendingCount: 3 }), waiting, TODAY);
    expect(line.tag).toEqual({ text: 'פתוחה', tone: 'neutral' });
    expect(line.sentence).toBe('3 חשבוניות מהתקופה מחכות לבדיקה');
    expect(line.primary).toEqual({ kind: 'review', label: 'לבדיקה (3)', documentId: 7 });
    expect(line.secondary).toEqual({ kind: 'export', label: 'ייצוא בכל זאת', leftOut: 3 });
  });

  it('open with nothing waiting: the end date, the days left and the normal export', () => {
    const line = stateLine(period(), [], TODAY);
    expect(line.sentence).toBe('עד 31.12 · עוד 23 ימים');
    expect(line.primary).toEqual({ kind: 'export', label: 'ייצוא לרו״ח', leftOut: 0 });
    expect(line.secondary).toBeNull();
  });

  it('the first and the last day of a period', () => {
    expect(stateLine(period(), [], '2026-12-01').sentence).toBe('עד 31.12 · עוד 30 ימים');
    expect(stateLine(period(), [], '2026-12-30').sentence).toBe('עד 31.12 · עוד יום אחד');
    expect(stateLine(period(), [], '2026-12-31').sentence).toBe('עד 31.12 · היום היום האחרון');
  });

  it('a two-month period counts to its own end', () => {
    const p = period({ start: '2026-11-01', end: '2026-12-31' });
    expect(stateLine(p, [], '2026-11-01').sentence).toBe('עד 31.12 · עוד 60 ימים');
  });

  it('ready: every captured invoice approved, "ייצוא לרו״ח"', () => {
    const line = stateLine(period({ state: 'ready', invoiceCount: 16 }), [], TODAY);
    expect(line.tag).toEqual({ text: 'מוכנה לייצוא', tone: 'success' });
    expect(line.sentence).toBe('כל 16 החשבוניות שנקלטו לתקופה אושרו');
    expect(line.primary?.kind).toBe('export');
  });

  it('awaiting-send: the download date, "סמן כנשלח" and "ייצוא שוב"', () => {
    const p = period({ state: 'awaiting-send', exportedAt: '2026-11-12T10:00:00Z' });
    const line = stateLine(p, [], TODAY);
    expect(line.tag?.text).toBe('ממתינה לשליחה');
    expect(line.sentence).toBe('הקובץ הורד ב־12/11');
    expect(line.primary).toEqual({ kind: 'mark-sent', label: 'סמן כנשלח' });
    expect(line.secondary).toEqual({ kind: 'export', label: 'ייצוא שוב', leftOut: 0 });
  });

  it('awaiting-send with items left out says how many', () => {
    const p = period({
      state: 'awaiting-send',
      exportedAt: '2026-11-12T10:00:00Z',
      pendingCount: 3,
    });
    expect(stateLine(p, [], TODAY).sentence).toBe('הקובץ הורד ב־12/11 · 3 לבדיקה לא נכללו');
    expect(stateLine(p, [], TODAY).sentenceLink).toBeNull();
  });

  it('awaiting-send: the left-out count opens the first one waiting in the period (ff)', () => {
    const p = period({
      state: 'awaiting-send',
      exportedAt: '2026-12-16T10:00:00Z',
      pendingCount: 1,
    });
    const waiting = [waitingItem({ id: 9, date: '2027-01-02' }), waitingItem({ id: 7 })];
    const line = stateLine(p, waiting, TODAY);
    expect(line.sentence).toBe('הקובץ הורד ב־16/12');
    expect(line.sentenceLink).toEqual({ label: '1 לבדיקה לא נכללו', documentId: 7 });
    expect(line.primary).toEqual({ kind: 'mark-sent', label: 'סמן כנשלח' });
  });

  it('sent: the date it was marked; the only action is "ביטול סימון"', () => {
    const p = period({ state: 'sent', exportedAt: '2026-11-12T10:00:00Z', sentAt: '2026-11-13' });
    const line = stateLine(p, [], TODAY);
    expect(line.tag).toEqual({ text: 'נשלחה לרו״ח', tone: 'success' });
    expect(line.sentence).toBe('סימנת שנשלחה ב־13/11');
    expect(line.primary).toBeNull();
    expect(line.secondary).toEqual({ kind: 'unmark', label: 'ביטול סימון' });
  });

  it('changed since the export: counts by kind, "ייצוא מעודכן" and the previous sending', () => {
    const p = period({
      state: 'awaiting-send',
      exportedAt: '2026-11-12T10:00:00Z',
      previousSentAt: '2026-11-13',
      changed: true,
      vatDifference: 9,
      changes: [
        {
          kind: 'added',
          invoiceId: 1,
          totalBefore: null,
          totalAfter: 118,
          vatBefore: null,
          vatAfter: 18,
          vatDifference: 18,
        },
        {
          kind: 'fixed',
          invoiceId: 2,
          totalBefore: 100,
          totalAfter: 118,
          vatBefore: 18,
          vatAfter: 18,
          vatDifference: 0,
        },
        {
          kind: 'deleted',
          invoiceId: 3,
          totalBefore: 59,
          totalAfter: null,
          vatBefore: 9,
          vatAfter: null,
          vatDifference: -9,
        },
      ],
    });
    const line = stateLine(p, [], TODAY);
    expect(line.changed).toBeTrue();
    expect(line.sentence).toBe('1 נוספה, 1 תוקנה ו־1 נמחקה מאז הייצוא ב־12/11');
    expect(line.notes).toEqual(['שליחה קודמת: 13/11']);
    expect(line.primary).toEqual({ kind: 'export', label: 'ייצוא מעודכן', leftOut: 0 });
  });

  it('changed with an item waiting in the period: "לבדיקה" first', () => {
    const p = period({
      state: 'sent',
      exportedAt: '2026-11-12T10:00:00Z',
      sentAt: '2026-11-13',
      pendingCount: 1,
      changed: true,
      changes: [
        {
          kind: 'added',
          invoiceId: 1,
          totalBefore: null,
          totalAfter: 118,
          vatBefore: null,
          vatAfter: 18,
          vatDifference: 18,
        },
      ],
    });
    const line = stateLine(p, [waitingItem({ id: 4 })], TODAY);
    expect(line.sentence).toBe('1 נוספה מאז הייצוא ב־12/11');
    expect(line.notes).toEqual(['סימנת שנשלחה ב־13/11']);
    expect(line.primary).toEqual({ kind: 'review', label: 'לבדיקה', documentId: 4 });
    expect(line.secondary?.kind).toBe('unmark');
  });

  it('no-invoices: no tag and no export (G4-01 b)', () => {
    const line = stateLine(period({ state: 'no-invoices', invoiceCount: 0 }), [], TODAY);
    expect(line.tag).toBeNull();
    expect(line.sentence).toBe('אין חשבוניות בתקופה');
    expect(line.primary).toBeNull();
    expect(line.secondary).toBeNull();
  });

  it('opens a failed item when none in the period is ready for review', () => {
    const waiting = [
      waitingItem({ id: 3, status: 'reading' }),
      waitingItem({ id: 2, status: 'failed', estimatedTotal: null }),
    ];
    expect(firstToReview(period(), waiting)).toBe(2);
    expect(firstToReview(period(), [waitingItem({ status: 'reading' })])).toBeNull();
  });

  it('counts plural changes', () => {
    const fixed = {
      kind: 'fixed' as const,
      invoiceId: 1,
      totalBefore: 1,
      totalAfter: 2,
      vatBefore: 0,
      vatAfter: 0,
      vatDifference: 0,
    };
    expect(changeParts({ changes: [fixed, { ...fixed, invoiceId: 2 }] })).toEqual(['2 תוקנו']);
  });
});
