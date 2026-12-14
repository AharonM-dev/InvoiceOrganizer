using System;

namespace API.DTOs;

public class WeekSummaryDto
{
    public DateOnly WeekStart { get; set; }

    /// <summary>Approved invoices only.</summary>
    public int Count { get; set; }

    /// <summary>Σ of the document totals including VAT of the approved invoices (<see cref="API.Services.Invoices.InvoiceAmounts.Total"/>).</summary>
    public decimal Total { get; set; }
}
