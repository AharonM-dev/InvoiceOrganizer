import { COPY } from '../../../core/copy/he';
import {
  dayMonth,
  dayMonthDotted,
  daysBetween,
  inPeriod,
  localDateOf,
  stateTag,
  stateTone,
} from './period-format';
import type { PeriodDto, WaitingItem } from './period.models';

const line = COPY.period.line;

/** What a state-line button does. */
export type LineAction =
  /** Opens a waiting invoice of the period for review. */
  | { kind: 'review'; label: string; documentId: number }
  /** Asks to confirm, then exports. `leftOut` waiting items are not in the file. */
  | { kind: 'export'; label: string; leftOut: number }
  | { kind: 'mark-sent'; label: string }
  | { kind: 'unmark'; label: string };

/** One line in "התקופה": tag, sentence, one action (spec §5.2). */
export interface StateLine {
  /** null for `no-invoices` (G4-01 b). */
  tag: { text: string; tone: 'neutral' | 'success' } | null;
  /** "השתנתה מאז הייצוא", the amber flag. */
  changed: boolean;
  sentence: string;
  /**
   * After the sentence, as a link: "N לבדיקה לא נכללו", opening the first such invoice, when an
   * exported period still has some waiting (ff). The period's own action stays as it is.
   */
  sentenceLink: { label: string; documentId: number } | null;
  /** A note under the sentence: the sending, or the previous one. */
  notes: string[];
  primary: LineAction | null;
  secondary: LineAction | null;
}

/**
 * The first waiting item dated in the period that can be opened for review: one to review, else a
 * failed one. The waiting list is newest upload first.
 */
export function firstToReview(period: PeriodDto, waiting: readonly WaitingItem[]): number | null {
  const ofPeriod = waiting.filter((w) => inPeriod(w.date, period));
  const item =
    ofPeriod.find((w) => w.status === 'to-review') ?? ofPeriod.find((w) => w.status === 'failed');
  return item?.id ?? null;
}

/**
 * The state line of a period (spec §5.2, §9 item 16), from the period's own figures. `today` is
 * `yyyy-MM-dd`; `waiting` is the waiting list, used only to find the invoice "לבדיקה" opens.
 */
export function stateLine(
  period: PeriodDto,
  waiting: readonly WaitingItem[],
  today: string,
): StateLine {
  const tagText = stateTag(period.state);
  const tag = tagText ? { text: tagText, tone: stateTone(period.state) } : null;
  const pending = period.pendingCount;
  const reviewId = pending > 0 ? firstToReview(period, waiting) : null;
  const review = (label: string): LineAction | null =>
    reviewId === null ? null : { kind: 'review', label, documentId: reviewId };
  const exportAction = (label: string): LineAction => ({ kind: 'export', label, leftOut: pending });

  const base = { tag, changed: false, notes: [] as string[], sentenceLink: null };

  switch (period.state) {
    case 'no-invoices':
      return { ...base, sentence: COPY.period.empty, primary: null, secondary: null };

    case 'open':
      if (pending > 0) {
        return {
          ...base,
          sentence: line.waitingInPeriod(pending),
          primary: review(line.reviewCount(pending)),
          secondary: exportAction(line.exportAnyway),
        };
      }
      return {
        ...base,
        sentence: line.until(dayMonthDotted(period.end), daysBetween(today, period.end)),
        primary: exportAction(line.export),
        secondary: null,
      };

    case 'ready':
      return {
        ...base,
        sentence: line.allApproved(period.invoiceCount),
        primary: exportAction(line.export),
        secondary: null,
      };

    case 'awaiting-send':
    case 'sent': {
      const exportedOn = period.exportedAt ? dayMonth(localDateOf(period.exportedAt)) : '';
      const notes: string[] = [];
      if (period.state === 'sent' && period.sentAt && period.changed) {
        notes.push(line.sentOn(dayMonth(period.sentAt)));
      }
      if (period.previousSentAt) notes.push(line.previousSent(dayMonth(period.previousSentAt)));

      if (period.changed) {
        return {
          ...base,
          changed: true,
          notes,
          sentence: line.sinceExport(changeParts(period), exportedOn),
          primary: review(line.review) ?? exportAction(line.exportUpdated),
          secondary:
            period.state === 'sent'
              ? { kind: 'unmark', label: line.unmark }
              : { kind: 'mark-sent', label: line.markSent },
        };
      }
      if (period.state === 'sent') {
        return {
          ...base,
          notes,
          sentence: line.sentOn(period.sentAt ? dayMonth(period.sentAt) : ''),
          primary: null,
          secondary: { kind: 'unmark', label: line.unmark },
        };
      }
      const downloaded = line.downloaded(exportedOn);
      // The left-out count links to the first of them; as text when none can be opened.
      const leftOutLink =
        pending > 0 && reviewId !== null
          ? { label: line.leftOut(pending), documentId: reviewId }
          : null;
      return {
        ...base,
        notes,
        sentence:
          pending > 0 && !leftOutLink ? `${downloaded} · ${line.leftOut(pending)}` : downloaded,
        sentenceLink: leftOutLink,
        primary: { kind: 'mark-sent', label: line.markSent },
        secondary: exportAction(line.exportAgain),
      };
    }
  }
}

/** "1 נוספה", "1 תוקנה", "1 נמחקה": the changes counted by kind, in that order. */
export function changeParts(period: Pick<PeriodDto, 'changes'>): string[] {
  const count = (kind: string) => period.changes.filter((c) => c.kind === kind).length;
  const parts: string[] = [];
  const added = count('added');
  const fixed = count('fixed');
  const deleted = count('deleted');
  if (added) parts.push(line.added(added));
  if (fixed) parts.push(line.fixed(fixed));
  if (deleted) parts.push(line.deleted(deleted));
  return parts;
}
