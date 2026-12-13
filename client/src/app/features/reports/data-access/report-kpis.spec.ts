import {
  CategorySummaryDto,
  InvoiceListDto,
} from '../../../shared/data-access/invoices/invoice.model';
import { calculateReportKpis } from './report-kpis';

// Only the fields the KPIs read; the file field (filePath / hasFile) is irrelevant here.
function invoice(invoiceDate: string, itemsTotal: number): InvoiceListDto {
  return {
    id: 0,
    invoiceNumber: 'T-1',
    invoiceDate,
    itemsTotal,
    supplierName: 'ספק',
  } as InvoiceListDto;
}

function category(categoryName: string | null, total: number): CategorySummaryDto {
  return { categoryId: 0, categoryName, count: 1, total };
}

describe('calculateReportKpis', () => {
  // Local dates, as the reports page builds them.
  const today = new Date(2026, 11, 8); // 8 Dec 2026

  // September, October and December; November has no invoices.
  const invoices = [
    invoice('2026-09-10', 100),
    invoice('2026-10-05', 200),
    invoice('2026-12-01', 120.2),
    invoice('2026-12-07', 180.2),
  ];

  describe('without a date range', () => {
    it('averages over the months from the first to the last invoice, empty months included', () => {
      const kpis = calculateReportKpis(invoices, [], 0, null, today);

      expect(kpis.totalSpend).toBe(600); // 600.4 rounded to whole shekels
      expect(kpis.averageMonths).toBe(4); // Sep..Dec
      expect(kpis.monthlyAverage).toBe(150); // 600.4 / 4
    });

    it('compares one monthly budget with this calendar month only', () => {
      const kpis = calculateReportKpis(invoices, [], 1000, null, today);

      expect(kpis.budget).toEqual({
        scope: 'currentMonth',
        months: 1,
        budgetTotal: 1000,
        spent: 300, // 120.2 + 180.2 in December
        remaining: 700,
      });
    });

    it('returns zeros, not NaN, when there are no invoices', () => {
      const kpis = calculateReportKpis([], [], 500, null, today);

      expect(kpis.totalSpend).toBe(0);
      expect(kpis.averageMonths).toBe(0);
      expect(kpis.monthlyAverage).toBe(0);
      expect(kpis.topCategory).toBe('-');
      expect(kpis.budget?.remaining).toBe(500);
    });
  });

  describe('with a date range', () => {
    // The API has already filtered the invoices to the range.
    const range = { from: new Date(2026, 9, 1), to: new Date(2026, 11, 31) }; // Oct..Dec
    const inRange = invoices.slice(1);

    it('averages over every month of the range', () => {
      const kpis = calculateReportKpis(inRange, [], 0, range, today);

      expect(kpis.totalSpend).toBe(500); // 500.4
      expect(kpis.averageMonths).toBe(3);
      expect(kpis.monthlyAverage).toBe(167); // 500.4 / 3 = 166.8
    });

    it('multiplies the monthly budget by the months in the range', () => {
      const kpis = calculateReportKpis(inRange, [], 1000, range, today);

      expect(kpis.budget).toEqual({
        scope: 'range',
        months: 3,
        budgetTotal: 3000,
        spent: 500,
        remaining: 2500,
      });
    });

    it('reports a negative remaining budget when spending is over budget', () => {
      const kpis = calculateReportKpis(inRange, [], 100, range, today);

      expect(kpis.budget?.remaining).toBe(300 - 500);
    });

    it('treats a range inside one month as a single month', () => {
      const oneDay = { from: new Date(2026, 11, 7), to: new Date(2026, 11, 7) };

      const kpis = calculateReportKpis([invoice('2026-12-07', 180.2)], [], 1000, oneDay, today);

      expect(kpis.averageMonths).toBe(1);
      expect(kpis.monthlyAverage).toBe(180);
      expect(kpis.budget?.remaining).toBe(820);
    });
  });

  it('has no budget card when no monthly budget is set', () => {
    expect(calculateReportKpis(invoices, [], 0, null, today).budget).toBeNull();
  });

  it('picks the category with the highest total', () => {
    const categories = [
      category('ציוד משרדי', 50),
      category('דלק ותחבורה', 400),
      category(null, 10),
    ];

    expect(calculateReportKpis(invoices, categories, 0, null, today).topCategory).toBe(
      'דלק ותחבורה',
    );
    expect(calculateReportKpis(invoices, [category(null, 10)], 0, null, today).topCategory).toBe(
      'אחר',
    );
  });

  it('shows "-" as the top category when categories are missing', () => {
    const missing = undefined as unknown as CategorySummaryDto[];

    expect(calculateReportKpis(invoices, missing, 0, null, today).topCategory).toBe('-');
  });

  it('counts an invoice without a date in the total but not in the month span or this month', () => {
    const withUndated = [...invoices, invoice('', 50)];

    const kpis = calculateReportKpis(withUndated, [], 1000, null, today);

    expect(kpis.totalSpend).toBe(650); // 600.4 + 50
    expect(kpis.averageMonths).toBe(4); // still Sep..Dec
    expect(kpis.budget?.spent).toBe(300); // December only
  });

  it('averages over 0 months, not NaN, when no invoice has a date', () => {
    const kpis = calculateReportKpis([invoice('', 50)], [], 0, null, today);

    expect(kpis.totalSpend).toBe(50);
    expect(kpis.averageMonths).toBe(0);
    expect(kpis.monthlyAverage).toBe(0);
  });

  it('treats a non-numeric total as 0', () => {
    const bad = invoice('2026-12-02', NaN);

    const kpis = calculateReportKpis([bad, invoice('2026-12-03', 40)], [], 100, null, today);

    expect(kpis.totalSpend).toBe(40);
    expect(kpis.budget?.spent).toBe(40);
  });
});
