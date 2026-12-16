using System.Text.Json.Serialization;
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

    /// <summary>
    /// The post-extraction checks behind <see cref="Warnings"/>, as stable codes with the values the client needs
    /// to word them (Q-10). Empty on drafts stored before codes existed. See <see cref="ExtractionCheck"/>.
    /// </summary>
    public List<ExtractionCheck> Checks { get; set; } = [];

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

/// <summary>
/// One finding of <c>ExtractedDataValidator</c>: a stable <see cref="Code"/> (one of <see cref="CheckCodes"/>) and
/// only the values that code uses; the others are null and left out of the JSON. The client owns the wording (Q-10).
/// </summary>
public sealed class ExtractionCheck
{
    public string Code { get; set; } = string.Empty;

    /// <summary>1-based line number (<see cref="CheckCodes.LineMismatch"/>).</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? Line { get; set; }

    /// <summary>The figure that was computed: unit price × quantity, or the sum of the lines.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? Computed { get; set; }

    /// <summary>The printed figure it was compared with: the line amount, the subtotal or the total.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? Printed { get; set; }

    /// <summary>The three printed totals (<see cref="CheckCodes.TotalsMismatch"/>).</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? Subtotal { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? VatAmount { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? Total { get; set; }

    /// <summary>The tax id as extracted (<see cref="CheckCodes.TaxIdCheckDigit"/>).</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? TaxId { get; set; }

    /// <summary>The invoice date (<see cref="CheckCodes.FutureDate"/>, <see cref="CheckCodes.OldDate"/>).</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DateOnly? Date { get; set; }

    /// <summary>The age limit in years (<see cref="CheckCodes.OldDate"/>).</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? Years { get; set; }

    /// <summary>
    /// The pre-VAT amount above which an allocation number is needed, as in force on the invoice date
    /// (<see cref="CheckCodes.AllocationMissing"/>).
    /// </summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? Threshold { get; set; }

    /// <summary>The saved invoice this one seems to repeat (<see cref="CheckCodes.DuplicateInvoice"/>).</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? InvoiceId { get; set; }
}

/// <summary>The codes of <see cref="ExtractionCheck"/>. Stable: the client keys its wording on them.</summary>
public static class CheckCodes
{
    /// <summary>No lines were extracted.</summary>
    public const string NoLines = "no-lines";

    /// <summary>A line's unit price × quantity differs from its printed amount.</summary>
    public const string LineMismatch = "line-mismatch";

    /// <summary>The sum of the lines differs from the printed subtotal (and from the total).</summary>
    public const string LinesVsSubtotal = "lines-vs-subtotal";

    /// <summary>No subtotal: the sum of the lines differs from the printed total (and from total − VAT).</summary>
    public const string LinesVsTotal = "lines-vs-total";

    /// <summary>Subtotal + VAT differs from the total.</summary>
    public const string TotalsMismatch = "totals-mismatch";

    /// <summary>The supplier's ח.פ. / ע.מ. fails its check digit.</summary>
    public const string TaxIdCheckDigit = "tax-id-check-digit";

    public const string NoDate = "no-date";
    public const string FutureDate = "future-date";

    /// <summary>Older than <see cref="ExtractionCheck.Years"/> years: probably a misread year.</summary>
    public const string OldDate = "old-date";

    /// <summary>
    /// The pre-VAT amount is above the allocation-number threshold of the invoice date
    /// (<see cref="ExtractionCheck.Threshold"/>) and there is no allocation number, so the VAT can't be deducted.
    /// </summary>
    public const string AllocationMissing = "allocation-missing";

    /// <summary>A manual entry with amounts but no VAT: it is summed with VAT 0 (D-30, B1).</summary>
    public const string VatMissing = "vat-missing";

    /// <summary>
    /// The same supplier and invoice number as one of the user's saved invoices (<see cref="ExtractionCheck.InvoiceId"/>).
    /// Not pure, so not part of <c>ExtractedDataValidator.Check</c> or its client mirror: the server finds it
    /// (<c>DuplicateInvoices</c>) and the client asks for it (D-30, A1).
    /// </summary>
    public const string DuplicateInvoice = "duplicate-invoice";

    public static readonly IReadOnlyList<string> All =
    [
        NoLines, LineMismatch, LinesVsSubtotal, LinesVsTotal, TotalsMismatch, TaxIdCheckDigit, NoDate, FutureDate, OldDate,
        AllocationMissing, VatMissing, DuplicateInvoice,
    ];
}
