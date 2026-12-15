using API.Entities;

namespace API.DTOs;

public class InvoiceListDto
{
    public int Id { get; set; }
    public string InvoiceNumber { get; set; } = string.Empty;
    public DateOnly InvoiceDate { get; set; }
    public InvoiceStatus Status { get; set; }

    /// <summary>Σ unit price × quantity of the lines. Not summed in reports: they use the document total.</summary>
    public decimal ItemsTotal { get; set; }

    /// <summary>Total including VAT as printed on the document; null when unknown.</summary>
    public decimal? Total { get; set; }

    /// <summary>The amount summed for this invoice, including VAT: see <c>InvoiceAmounts.Total</c>.</summary>
    public decimal Amount { get; set; }

    public string Currency { get; set; } = Invoice.DefaultCurrency;
    public string? SupplierName { get; set; }
    public DateOnly? DueDate { get; set; }
    public bool IsPaid { get; set; }
    public bool HasFile { get; set; }
}
