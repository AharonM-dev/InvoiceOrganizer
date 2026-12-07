import { CategorySummaryDto, InvoiceListDto } from "../../invoices/models/invoice.model";

export interface ReportKpis {
  totalSpend: number;
  monthlyAverage: number;
  topCategory: string;
  savings: number;
}

export function calculateReportKpis(
    invoices: InvoiceListDto[],
    categories: CategorySummaryDto[],
    monthlyBudget: number,
    monthsCount: number
): ReportKpis {
    const totalSpend = invoices.reduce((sum, i) => sum + (i.total || 0), 0);

    const monthlyAverage =
        monthsCount > 0 ? Math.round(totalSpend / monthsCount) : 0;
    
    const topCategory =
        categories?.length
            ? categories.reduce((a, b) => (a.total > b.total ? a : b)).categoryName ?? '-'
            : '-';
    
    const savings = monthlyBudget > 0
        ? monthlyBudget * monthsCount - totalSpend
        : 0;
    return {
        totalSpend,
        monthlyAverage,
        topCategory,
        savings
    };
}
