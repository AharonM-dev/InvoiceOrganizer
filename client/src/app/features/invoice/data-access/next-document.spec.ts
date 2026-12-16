import { WaitingRef, nextToReview, othersToReview } from './next-document';

const review = (...ids: number[]): WaitingRef[] => ids.map((id) => ({ id, status: 'to-review' }));

describe('nextToReview (R5.2)', () => {
  it('opens the one after this one in the waiting order', () => {
    expect(nextToReview(review(5, 4, 3), review(5, 3), 4)).toBe(3);
  });

  it('goes back to the top after the last one', () => {
    expect(nextToReview(review(5, 4, 3), review(5, 4), 3)).toBe(5);
  });

  it('skips one approved or deleted meanwhile, and one not for review', () => {
    const before = [...review(5, 4), { id: 3, status: 'reading' }, ...review(2)];
    const after = [{ id: 3, status: 'reading' }, ...review(2)];
    expect(nextToReview(before, after, 4)).toBe(2);
  });

  it('opens a new one that arrived meanwhile when nothing else waits', () => {
    expect(nextToReview(review(4), review(9), 4)).toBe(9);
  });

  it('is null when nothing else waits, never the current one', () => {
    expect(nextToReview(review(4), review(4), 4)).toBeNull();
    expect(nextToReview([], [], 4)).toBeNull();
  });
});

describe('othersToReview', () => {
  it('reads "אשר" on the last one', () => {
    expect(othersToReview(review(4), 4)).toBeFalse();
    expect(othersToReview(review(4, 3), 4)).toBeTrue();
    expect(othersToReview([{ id: 3, status: 'failed' }], 4)).toBeFalse();
    expect(othersToReview(review(3), null)).toBeTrue();
  });
});
