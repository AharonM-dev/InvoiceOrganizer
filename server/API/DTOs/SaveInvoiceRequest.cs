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
    /// <summary>An existing supplier of the user. When null, the supplier is matched by
    /// <see cref="SupplierTaxId"/>, then by <see cref="SupplierName"/>, or created from them (Q-09).</summary>
    public int? SupplierId { get; set; }

    /// <summary>Used only when <see cref="SupplierId"/> is null.</summary>
    public string? SupplierName { get; set; }

    /// <summary>ח.פ. / ע.מ.; used only when <see cref="SupplierId"/> is null.</summary>
    public string? SupplierTaxId { get; set; }

    public string? InvoiceNumber { get; set; }
    public DateOnly? InvoiceDate { get; set; }
    public DocumentType? DocumentType { get; set; }

    /// <summary>The invoice's category, also the default for lines without one. Optional.</summary>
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

    /// <summary>Optional: with no lines, the document total is required (<see cref="InvoiceInputValidator"/>).</summary>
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
