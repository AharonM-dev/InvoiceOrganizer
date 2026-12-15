using System.Text.Json.Serialization;
using API.DTOs;
using API.DTOs.Ocr;

namespace API.Services.Invoices;

/// <summary>Where a saved field's value came from (S-02 level b). Codes only: the client words them (G3-03).</summary>
[JsonConverter(typeof(JsonStringEnumConverter<FieldSource>))]
public enum FieldSource
{
    /// <summary>The saved value is the one extraction read from the document ("מהמסמך").</summary>
    [JsonStringEnumMemberName("document")]
    Document,

    /// <summary>The user changed it, or typed one where extraction found none ("תוקן ידנית").</summary>
    [JsonStringEnumMemberName("edited")]
    Edited,

    /// <summary>Neither extraction nor the user gave it a value.</summary>
    [JsonStringEnumMemberName("none")]
    None,
}

/// <summary>
/// The source of each field extraction can fill. Category is not extracted, so it has no mark; the lines are one
/// entry: the same lines as extracted, or not.
/// </summary>
public sealed record FieldSourcesDto(
    FieldSource Supplier,
    FieldSource InvoiceNumber,
    FieldSource InvoiceDate,
    FieldSource DocumentType,
    FieldSource Subtotal,
    FieldSource VatAmount,
    FieldSource Total,
    FieldSource AllocationNumber,
    FieldSource Currency,
    FieldSource DueDate,
    FieldSource Items);

/// <summary>
/// Compares a saved invoice with what extraction read from its document (<c>UploadedDocument.ExtractedJson</c>,
/// which keeps the extraction as it was; the review saves only the invoice). Pure, so it is unit-tested alone.
/// </summary>
public static class FieldSources
{
    /// <summary>Amounts closer than this are the same (agorot of rounding).</summary>
    public const decimal AmountTolerance = 0.01m;

    /// <param name="invoice">The saved invoice.</param>
    /// <param name="supplierTaxId">The saved supplier's tax id, as stored.</param>
    /// <param name="extracted">The document's extraction.</param>
    public static FieldSourcesDto Compare(InvoiceDetailDto invoice, string? supplierTaxId, ExtractedData extracted) => new(
        Supplier: SupplierSource(invoice, supplierTaxId, extracted),
        InvoiceNumber: Of(Text(invoice.InvoiceNumber), Text(extracted.InvoiceNumber)),
        InvoiceDate: Of(invoice.InvoiceDate, extracted.InvoiceDate),
        DocumentType: Of(invoice.DocumentType, extracted.DocumentType),
        Subtotal: OfAmount(invoice.Subtotal, extracted.Subtotal),
        VatAmount: OfAmount(invoice.VatAmount, extracted.VatAmount),
        Total: OfAmount(invoice.Total, extracted.Total),
        AllocationNumber: Of(Text(invoice.AllocationNumber), Text(extracted.AllocationNumber)),
        // A blank currency is saved as the default (ILS), so a default saved where none was read is not an edit.
        Currency: Of(InvoiceInput.NormalizeCurrency(invoice.Currency), InvoiceInput.NormalizeCurrency(extracted.Currency)),
        DueDate: Of(invoice.DueDate, extracted.DueDate),
        // A stored extraction always has a list of lines; a hand-edited or damaged one may not.
        Items: ItemsSource(invoice.Items, (extracted.Items ?? []).Where(i => i is not null).ToList()));

    private static FieldSource Of<T>(T? saved, T? extracted) where T : struct =>
        saved is null && extracted is null ? FieldSource.None
        : Nullable.Equals(saved, extracted) ? FieldSource.Document
        : FieldSource.Edited;

    private static FieldSource Of<T>(T saved, T? extracted) where T : struct => Of((T?)saved, extracted);

    private static FieldSource Of(string? saved, string? extracted) =>
        saved is null && extracted is null ? FieldSource.None
        : string.Equals(saved, extracted, StringComparison.Ordinal) ? FieldSource.Document
        : FieldSource.Edited;

    private static FieldSource OfAmount(decimal? saved, decimal? extracted) =>
        saved is null && extracted is null ? FieldSource.None
        : saved is { } s && extracted is { } e && SameAmount(s, e) ? FieldSource.Document
        : FieldSource.Edited;

    /// <summary>
    /// The supplier is the one extraction read when it matches by id; else by normalised tax id when both the
    /// extraction and the saved supplier have one; else by trimmed name. That follows <c>SupplierResolver</c>, which
    /// falls back to the name, so a supplier with no tax id picked by its name is not an edit. An invoice always
    /// has a supplier, so one chosen where nothing was read is an edit.
    /// </summary>
    private static FieldSource SupplierSource(InvoiceDetailDto invoice, string? supplierTaxId, ExtractedData extracted)
    {
        if (extracted.SupplierId is { } id)
            return id == invoice.SupplierId ? FieldSource.Document : FieldSource.Edited;

        if (TaxIds.Normalize(extracted.SupplierTaxId) is { } taxId && TaxIds.Normalize(supplierTaxId) is { } savedTaxId)
            return taxId == savedTaxId ? FieldSource.Document : FieldSource.Edited;

        return Text(extracted.SupplierName) is { } name &&
               string.Equals(name, Text(invoice.SupplierName), StringComparison.OrdinalIgnoreCase)
            ? FieldSource.Document
            : FieldSource.Edited;
    }

    /// <summary>The same lines, in any order: name (trimmed), unit price and quantity. A line's category is not extracted.</summary>
    private static FieldSource ItemsSource(IReadOnlyCollection<InvoiceItemDetailDto> saved, IReadOnlyCollection<ExtractedItemDto> extracted)
    {
        if (saved.Count == 0 && extracted.Count == 0)
            return FieldSource.None;
        if (saved.Count != extracted.Count)
            return FieldSource.Edited;

        var unmatched = extracted.ToList();
        foreach (var line in saved)
        {
            var match = unmatched.FindIndex(e =>
                string.Equals(Text(e.Name), Text(line.Name), StringComparison.Ordinal) &&
                SameAmount(e.UnitPrice, line.UnitPrice) && SameAmount(e.Quantity, line.Quantity));
            if (match < 0)
                return FieldSource.Edited;
            unmatched.RemoveAt(match);
        }
        return FieldSource.Document;
    }

    private static bool SameAmount(decimal a, decimal b) => Math.Abs(a - b) <= AmountTolerance;

    /// <summary>Trimmed; blank is no value.</summary>
    private static string? Text(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
