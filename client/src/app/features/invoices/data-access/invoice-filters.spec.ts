import { convertToParamMap } from '@angular/router';
import {
  FilterOptions,
  NO_FILTERS,
  activeFilterCount,
  filtersFromParams,
  filtersToParams,
  isNarrowed,
  sameFilters,
  toSearchQuery,
  withKnownValues,
} from './invoice-filters';
import { searchParams } from './invoice-search.service';

const OPTIONS: FilterOptions = {
  periodStarts: new Set(['2026-12-01', '2026-11-01']),
  supplierIds: new Set([20, 21]),
  categoryIds: new Set([1, 2]),
};

describe('invoice filters', () => {
  it('reads every filter from the query string', () => {
    const f = filtersFromParams(
      convertToParamMap({
        q: 'דלק',
        period: '2026-12-01',
        supplierId: '20',
        categoryId: '2',
        from: '2026-12-01',
        to: '2026-12-15',
      }),
    );
    expect(f).toEqual({
      q: 'דלק',
      period: '2026-12-01',
      supplierId: 20,
      categoryId: 2,
      noCategory: false,
      from: '2026-12-01',
      to: '2026-12-15',
    });
  });

  it('leaves out malformed values: not a date, not an id', () => {
    const f = filtersFromParams(
      convertToParamMap({
        period: 'december',
        supplierId: 'abc',
        categoryId: '-3',
        from: '2026-02-30',
        to: '2026-12-1',
      }),
    );
    expect(f).toEqual(NO_FILTERS);
  });

  it('"ללא קטגוריה" wins over a category id', () => {
    const f = filtersFromParams(convertToParamMap({ noCategory: 'true', categoryId: '2' }));
    expect(f.noCategory).toBeTrue();
    expect(f.categoryId).toBeNull();
  });

  it('drops a period, supplier or category the user does not have', () => {
    const f = withKnownValues(
      { ...NO_FILTERS, period: '2026-12-02', supplierId: 99, categoryId: 7, from: '2026-12-01' },
      OPTIONS,
    );
    expect(f).toEqual({ ...NO_FILTERS, from: '2026-12-01' });
    const kept = withKnownValues(
      { ...NO_FILTERS, period: '2026-11-01', supplierId: 21, categoryId: 1 },
      OPTIONS,
    );
    expect(kept).toEqual({ ...NO_FILTERS, period: '2026-11-01', supplierId: 21, categoryId: 1 });
  });

  it('writes every key, null when empty, and trims the search text', () => {
    expect(filtersToParams({ ...NO_FILTERS, q: '  450 ', noCategory: true })).toEqual({
      q: '450',
      period: null,
      supplierId: null,
      categoryId: null,
      noCategory: 'true',
      from: null,
      to: null,
    });
  });

  it('counts the filters, not the search text; a range counts once', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, q: 'x' })).toBe(0);
    expect(isNarrowed({ ...NO_FILTERS, q: 'x' })).toBeTrue();
    expect(
      activeFilterCount({
        ...NO_FILTERS,
        period: '2026-12-01',
        from: '2026-12-01',
        to: '2026-12-02',
      }),
    ).toBe(2);
    expect(activeFilterCount({ ...NO_FILTERS, noCategory: true, supplierId: 20 })).toBe(2);
  });

  it('compares filters with the search text trimmed', () => {
    expect(sameFilters({ ...NO_FILTERS, q: 'abc ' }, { ...NO_FILTERS, q: 'abc' })).toBeTrue();
    expect(sameFilters({ ...NO_FILTERS, period: '2026-12-01' }, NO_FILTERS)).toBeFalse();
  });

  it('sends only what is set, in a fixed order, and no offset 0', () => {
    const all = searchParams(
      toSearchQuery(
        {
          q: ' 450 ',
          period: '2026-12-01',
          supplierId: 20,
          categoryId: null,
          noCategory: true,
          from: '2026-12-01',
          to: '2026-12-31',
        },
        40,
      ),
    );
    expect(all.toString()).toBe(
      'q=450&period=2026-12-01&supplierId=20&noCategory=true&from=2026-12-01&to=2026-12-31&offset=40',
    );
    expect(searchParams(toSearchQuery(NO_FILTERS)).toString()).toBe('');
  });
});
