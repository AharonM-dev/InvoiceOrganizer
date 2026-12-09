using API.Entities;
using API.Services.Invoices;

namespace API.DTOs.Ocr;

/// <summary>
/// Provider-neutral invoice draft. Produced by an <c>IInvoiceExtractor</c>, stored as JSON on the
/// uploaded document, edited by the user on the review screen and posted back to be saved.
/// </summary>
public class ExtractedData
{
    public int UploadedDocumentId { get; set; }

    // Supplier. SupplierId is set by the UI when the user picks a supplier explicitly and takes
    // precedence over the extracted name / tax id when the invoice is saved.
    public int? SupplierId { get; set; }
    public string? SupplierName { get; set; }

    /// <summary>Israeli company / business number (ח.פ / ע.מ) as printed, digits only when possible.</summary>
    public string? SupplierTaxId { get; set; }

    public string? InvoiceNumber { get; set; }
    public DateOnly? InvoiceDate { get; set; }

    /// <summary>Amount before VAT, as printed on the invoice.</summary>
    public decimal? Subtotal { get; set; }
    public decimal? VatAmount { get; set; }

    /// <summary>Amount including VAT, as printed on the invoice.</summary>
    public decimal? Total { get; set; }

    /// <summary>ISO 4217 code, e.g. "ILS".</summary>
    public string? Currency { get; set; }

    // Not extracted yet (G2 adds DocumentType and AllocationNumber to the LLM schema);
    // set by the user on the review screen and saved with the invoice.
    public DocumentType? DocumentType { get; set; }
    public string? AllocationNumber { get; set; }
    public DateOnly? DueDate { get; set; }
    public bool IsPaid { get; set; }

    /// <summary>Default category for lines without one.</summary>
    public int? CategoryId { get; set; }

    public List<ExtractedItemDto> Items { get; set; } = [];

    /// <summary>
    /// Non-blocking findings from extraction and post-extraction validation, shown to the user
    /// on the review screen. User-facing, so the messages are in Hebrew.
    /// </summary>
    public List<string> Warnings { get; set; } = [];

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
