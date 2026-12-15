using API.Entities;
using API.Services.Invoices;

namespace API.DTOs;

/// <summary>GET /api/invoices/{id}, and the response of POST and PUT.</summary>
public class InvoiceDetailDto
{
    public int Id { get; set; }
    public string InvoiceNumber { get; set; } = string.Empty;
    public DateOnly InvoiceDate { get; set; }
    public InvoiceStatus Status { get; set; }
    public DocumentType? DocumentType { get; set; }

    public int SupplierId { get; set; }
    public string? SupplierName { get; set; }

    /// <summary>Default category for lines without one.</summary>
    public int? CategoryId { get; set; }

    /// <summary>Σ unit price × quantity of the lines. Not summed in reports: they use the document total.</summary>
    public decimal ItemsTotal { get; set; }

    /// <summary>Amounts as printed on the document; null when unknown.</summary>
    public decimal? Subtotal { get; set; }
    public decimal? VatAmount { get; set; }
    public decimal? Total { get; set; }

    /// <summary>The amount summed for this invoice, including VAT: see <c>InvoiceAmounts.Total</c>.</summary>
    public decimal Amount { get; set; }

    public string Currency { get; set; } = Invoice.DefaultCurrency;
    public string? AllocationNumber { get; set; }
    public DateOnly? DueDate { get; set; }
    public bool IsPaid { get; set; }

    /// <summary>The original file exists; fetch it from GET /api/documents/by-invoice/{id}/file.</summary>
    public bool HasFile { get; set; }
    public int? UploadedDocumentId { get; set; }

    /// <summary>
    /// For each field extraction can fill, whether the saved value came from the document or was edited
    /// (S-02 level b). Only on <c>GET /api/invoices/{id}</c>. Null for an invoice entered by hand, or when the
    /// document's extraction can't be read.
    /// </summary>
    public FieldSourcesDto? FieldSources { get; set; }

    public List<InvoiceItemDetailDto> Items { get; set; } = new();
}

public class InvoiceItemDetailDto
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public decimal UnitPrice { get; set; }
    public decimal Quantity { get; set; }

    /// <summary>Null: the line uses the invoice's default category.</summary>
    public int? CategoryId { get; set; }
}
