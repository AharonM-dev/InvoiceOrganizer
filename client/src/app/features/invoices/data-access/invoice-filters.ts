import { ParamMap, Params } from '@angular/router';
import { InvoiceSearchQuery } from '../../../shared/data-access/invoices/invoice.model';
import { isYmd } from '../../../shared/format/dates-and-money';

/*
 * The invoices list's search and filters, as they live in the URL's query string (spec §4.2), so
 * back, reload and a shared link keep them. Home links here with `?supplierId=<id>&period=<start>`
 * and `?period=<start>`. Pure functions, no Angular state.
 */

export interface InvoiceFilters {
  /** The search text as typed; trimmed when sent. */
  q: string;
  /** A period's first day, `yyyy-MM-dd`. */
  period: string | null;
  supplierId: number | null;
  categoryId: number | null;
  /** "ללא קטגוריה": never together with `categoryId`. */
  noCategory: boolean;
  from: string | null;
  to: string | null;
}

export const NO_FILTERS: InvoiceFilters = {
  q: '',
  period: null,
  supplierId: null,
  categoryId: null,
  noCategory: false,
  from: null,
  to: null,
};

/** The values the user's own lists hold: a filter outside them is dropped. */
export interface FilterOptions {
  periodStarts: ReadonlySet<string>;
  supplierIds: ReadonlySet<number>;
  categoryIds: ReadonlySet<number>;
}

/** Reads the query string; a malformed value (not a date, not an id) is left out. */
export function filtersFromParams(params: ParamMap): InvoiceFilters {
  const noCategory = params.get('noCategory') === 'true';
  return {
    q: params.get('q') ?? '',
    period: ymdOrNull(params.get('period')),
    supplierId: idOrNull(params.get('supplierId')),
    categoryId: noCategory ? null : idOrNull(params.get('categoryId')),
    noCategory,
    from: ymdOrNull(params.get('from')),
    to: ymdOrNull(params.get('to')),
  };
}

/** Drops a period, supplier or category the user doesn't have, quietly (spec §4.2, R6.1). */
export function withKnownValues(filters: InvoiceFilters, options: FilterOptions): InvoiceFilters {
  return {
    ...filters,
    period: filters.period && options.periodStarts.has(filters.period) ? filters.period : null,
    supplierId:
      filters.supplierId !== null && options.supplierIds.has(filters.supplierId)
        ? filters.supplierId
        : null,
    categoryId:
      filters.categoryId !== null && options.categoryIds.has(filters.categoryId)
        ? filters.categoryId
        : null,
  };
}

/** Every key of the list, null when empty, so a navigation replaces the whole query string. */
export function filtersToParams(filters: InvoiceFilters): Params {
  const q = filters.q.trim();
  return {
    q: q || null,
    period: filters.period,
    supplierId: filters.supplierId,
    categoryId: filters.noCategory ? null : filters.categoryId,
    noCategory: filters.noCategory ? 'true' : null,
    from: filters.from,
    to: filters.to,
  };
}

export function sameFilters(a: InvoiceFilters, b: InvoiceFilters): boolean {
  return (
    a.q.trim() === b.q.trim() &&
    a.period === b.period &&
    a.supplierId === b.supplierId &&
    a.categoryId === b.categoryId &&
    a.noCategory === b.noCategory &&
    a.from === b.from &&
    a.to === b.to
  );
}

/** How many filters are on, as "מסננים (2)" counts them: the search text is not one. */
export function activeFilterCount(filters: InvoiceFilters): number {
  return [
    filters.period !== null,
    filters.supplierId !== null,
    filters.categoryId !== null || filters.noCategory,
    filters.from !== null || filters.to !== null,
  ].filter(Boolean).length;
}

/** Whether the list is narrowed at all: by a filter or by the search text. */
export function isNarrowed(filters: InvoiceFilters): boolean {
  return activeFilterCount(filters) > 0 || filters.q.trim() !== '';
}

export function toSearchQuery(filters: InvoiceFilters, offset = 0): InvoiceSearchQuery {
  return {
    q: filters.q.trim() || undefined,
    period: filters.period ?? undefined,
    supplierId: filters.supplierId ?? undefined,
    categoryId: filters.noCategory ? undefined : (filters.categoryId ?? undefined),
    noCategory: filters.noCategory || undefined,
    from: filters.from ?? undefined,
    to: filters.to ?? undefined,
    offset: offset || undefined,
  };
}

function ymdOrNull(value: string | null): string | null {
  return isYmd(value) ? value : null;
}

function idOrNull(value: string | null): number | null {
  if (!value || !/^\d{1,9}$/.test(value)) return null;
  const id = Number(value);
  return id > 0 ? id : null;
}
