import {
  CategorySummaryDto,
  InvoiceListDto,
} from '../../../shared/data-access/invoices/invoice.model';
import {
  isSameMonth,
  monthsBetweenInclusive,
  parseDateOnlyLocal,
  toWholeShekels,
} from '../../../shared/analytics/invoiceAnalyticsDate';

/** An applied date filter; both ends are inclusive. */
export interface DateRangeFilter {
  from: Date;
  to: Date;
}

/**
 * Remaining budget for the period the reports page measures:
 * - 'range': budget × months in the selected range − spending in that range.
 * - 'currentMonth': no range selected, so one monthly budget − spending this calendar month.
 */
export interface BudgetBalance {
  scope: 'range' | 'currentMonth';
  months: number;
  budgetTotal: number;
  spent: number;
  /** Negative when spending is over budget. */
  remaining: number;
}

export interface ReportKpis {
  totalSpend: number;
  /** totalSpend / averageMonths, or 0 when there are no invoices. */
  monthlyAverage: number;
  /** Months the average is spread over; 0 when there is nothing to average. */
  averageMonths: number;
  topCategory: string;
  /** null when no monthly budget is set (budget <= 0). */
  budget: BudgetBalance | null;
}

/**
 * Computes the reports KPI strip.
 *
 * `invoices` must already be filtered to `range` by the API (or be all invoices when
 * there is no range). `today` is injected so the "current month" rule is testable.
 */
export function calculateReportKpis(
  invoices: InvoiceListDto[],
  categories: CategorySummaryDto[],
  monthlyBudget: number,
  range: DateRangeFilter | null,
  today: Date,
): ReportKpis {
  const totalSpend = sumTotals(invoices);

  // Average: over the months of the selected range, or, with no range, over the months
  // from the first invoice to the last one (inclusive, empty months in between count).
  const averageMonths = range
    ? monthsBetweenInclusive(range.from, range.to)
    : invoiceSpanMonths(invoices);
  const monthlyAverage = averageMonths > 0 ? toWholeShekels(totalSpend / averageMonths) : 0;

  const topCategory = categories?.length
    ? (categories.reduce((a, b) => (a.total > b.total ? a : b)).categoryName ?? 'אחר')
    : '-';

  return {
    totalSpend: toWholeShekels(totalSpend),
    monthlyAverage,
    averageMonths,
    topCategory,
    budget: calculateBudgetBalance(invoices, monthlyBudget, range, today),
  };
}

function calculateBudgetBalance(
  invoices: InvoiceListDto[],
  monthlyBudget: number,
  range: DateRangeFilter | null,
  today: Date,
): BudgetBalance | null {
  if (!(monthlyBudget > 0)) return null;

  // Amounts are rounded to whole shekels before subtracting, so the card always reads
  // exactly "budget − spent" with the numbers shown elsewhere on the page.
  if (range) {
    const months = monthsBetweenInclusive(range.from, range.to);
    const budgetTotal = toWholeShekels(monthlyBudget * months);
    const spent = toWholeShekels(sumTotals(invoices));
    return { scope: 'range', months, budgetTotal, spent, remaining: budgetTotal - spent };
  }

  const budgetTotal = toWholeShekels(monthlyBudget);
  const spent = toWholeShekels(
    sumTotals(
      invoices.filter(
        (i) => i.invoiceDate && isSameMonth(parseDateOnlyLocal(i.invoiceDate), today),
      ),
    ),
  );
  return { scope: 'currentMonth', months: 1, budgetTotal, spent, remaining: budgetTotal - spent };
}

/** Calendar months from the earliest to the latest invoice date, inclusive; 0 if none. */
function invoiceSpanMonths(invoices: InvoiceListDto[]): number {
  const dates = invoices
    .filter((i) => !!i.invoiceDate)
    .map((i) => parseDateOnlyLocal(i.invoiceDate).getTime());
  if (!dates.length) return 0;
  return monthsBetweenInclusive(new Date(Math.min(...dates)), new Date(Math.max(...dates)));
}

function sumTotals(invoices: InvoiceListDto[]): number {
  return invoices.reduce((sum, i) => sum + (Number(i.itemsTotal) || 0), 0);
}
