using System;

namespace API.DTOs;

public class SupplierSummaryDto
{
    public int SupplierId { get; set; }
    public string? SupplierName { get; set; }

    /// <summary>Approved invoices only.</summary>
    public int Count { get; set; }

    /// <summary>Σ of the document totals including VAT of the approved invoices (<see cref="API.Services.Invoices.InvoiceAmounts.Total"/>).</summary>
    public decimal Total { get; set; }
}
