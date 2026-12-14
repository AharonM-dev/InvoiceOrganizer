namespace API.DTOs;

/// <summary>Spending per invoice category, approved invoices only. Line categories are not split out;
/// uncategorised invoices are one row with a null <see cref="CategoryId"/>.</summary>
public class CategorySummaryDto
{
    public int? CategoryId { get; set; }
    public string? CategoryName { get; set; }

    /// <summary>Number of invoices (not lines).</summary>
    public int Count { get; set; }

    /// <summary>Σ of the document totals including VAT of the approved invoices (<see cref="API.Services.Invoices.InvoiceAmounts.Total"/>).</summary>
    public decimal Total { get; set; }
}
