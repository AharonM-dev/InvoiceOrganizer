using API.Entities;
using API.Services.Invoices;

namespace API.DTOs;

/// <summary>
/// Request body for POST /api/invoices (manual entry, no file) and PUT /api/invoices/{id} (edit).
/// Only user-editable fields: owner, status and file are never taken from the client.
/// Validated by <see cref="InvoiceInputValidator"/>; errors come back as a ValidationProblemDetails.
/// </summary>
public class SaveInvoiceRequest
{
    public int? SupplierId { get; set; }
    public string? InvoiceNumber { get; set; }
    public DateOnly? InvoiceDate { get; set; }
    public DocumentType? DocumentType { get; set; }

    /// <summary>Default category for lines without one.</summary>
    public int? CategoryId { get; set; }

    /// <summary>Amounts as printed on the document (all optional).</summary>
    public decimal? Subtotal { get; set; }
    public decimal? VatAmount { get; set; }
    public decimal? Total { get; set; }

    /// <summary>ISO 4217; defaults to ILS.</summary>
    public string? Currency { get; set; }
    public string? AllocationNumber { get; set; }
    public DateOnly? DueDate { get; set; }
    public bool IsPaid { get; set; }

    public List<SaveInvoiceItemRequest> Items { get; set; } = [];

    public InvoiceInput ToInput() => new()
    {
        InvoiceNumber = InvoiceNumber,
        InvoiceDate = InvoiceDate,
        DocumentType = DocumentType,
        CategoryId = CategoryId,
        Subtotal = Subtotal,
        VatAmount = VatAmount,
        Total = Total,
        Currency = Currency,
        AllocationNumber = AllocationNumber,
        DueDate = DueDate,
        IsPaid = IsPaid,
        Items = Items.Select(i => new InvoiceLineInput
        {
            Name = i.Name,
            UnitPrice = i.UnitPrice,
            Quantity = i.Quantity,
            CategoryId = i.CategoryId,
        }).ToList(),
    };
}

public class SaveInvoiceItemRequest
{
    public string? Name { get; set; }
    public decimal? UnitPrice { get; set; }
    public decimal? Quantity { get; set; }
    public int? CategoryId { get; set; }
}
