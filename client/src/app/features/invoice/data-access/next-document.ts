/** The part of a waiting item (GET /api/documents/waiting) the next document is chosen by. */
export interface WaitingRef {
  id: number;
  status: string;
}

/**
 * "אשר והמשך לבאה" (R5.2): the document to open after `currentId` is approved. The next one waiting
 * for review after it in the order the list had when the screen opened (`before`), among those
 * still waiting now (`after`, read after the save); else the first one still waiting, from the top.
 * Never the current one; null when nothing else waits for review. A document approved or deleted
 * meanwhile, in another tab, is not in `after`, so it is skipped.
 */
export function nextToReview(
  before: readonly WaitingRef[],
  after: readonly WaitingRef[],
  currentId: number,
): number | null {
  const waiting = after.filter((item) => item.status === 'to-review' && item.id !== currentId);
  const stillWaiting = new Set(waiting.map((item) => item.id));
  const index = before.findIndex((item) => item.id === currentId);
  if (index >= 0) {
    const next = before.slice(index + 1).find((item) => stillWaiting.has(item.id));
    if (next) return next.id;
  }
  return waiting[0]?.id ?? null;
}

/** Whether another document than `currentId` waits for review: the button reads "אשר" if not. */
export function othersToReview(items: readonly WaitingRef[], currentId: number | null): boolean {
  return items.some((item) => item.status === 'to-review' && item.id !== currentId);
}
