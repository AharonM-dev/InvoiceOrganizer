import { calculateBudgetUsage } from './dashboard';

describe('calculateBudgetUsage', () => {
  it('returns null when no budget is set', () => {
    expect(calculateBudgetUsage(500, 0)).toBeNull();
    expect(calculateBudgetUsage(500, -100)).toBeNull();
    expect(calculateBudgetUsage(500, NaN)).toBeNull();
  });

  it('is neutral below 80% of the budget', () => {
    expect(calculateBudgetUsage(799, 1000)).toEqual({ percent: 80, level: 'neutral', overBy: 0 });
    expect(calculateBudgetUsage(0, 1000)).toEqual({ percent: 0, level: 'neutral', overBy: 0 });
  });

  it('warns from 80% up to and including 100%', () => {
    expect(calculateBudgetUsage(800, 1000)).toEqual({ percent: 80, level: 'warn', overBy: 0 });
    expect(calculateBudgetUsage(1000, 1000)).toEqual({ percent: 100, level: 'warn', overBy: 0 });
  });

  it('is over budget, with the overage in whole shekels, above 100%', () => {
    expect(calculateBudgetUsage(1430, 1000)).toEqual({ percent: 143, level: 'over', overBy: 430 });
  });

  it('compares whole shekels, so a sub-shekel overage is not "over"', () => {
    // 1000.4 rounds to 1000: shown as exactly the budget, so no "over by ₪0".
    expect(calculateBudgetUsage(1000.4, 1000)).toEqual({ percent: 100, level: 'warn', overBy: 0 });
    expect(calculateBudgetUsage(1000.6, 1000)).toEqual({ percent: 100, level: 'over', overBy: 1 });
  });

  it('treats a non-finite spent amount as 0', () => {
    expect(calculateBudgetUsage(NaN, 1000)).toEqual({ percent: 0, level: 'neutral', overBy: 0 });
  });
});
