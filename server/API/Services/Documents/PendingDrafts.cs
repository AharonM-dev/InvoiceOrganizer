using System.Text.Json;
using API.Constants;
using API.DTOs.Ocr;

namespace API.Services.Documents;

/// <summary>A document in the queue as both the waiting list and the period summary count it.</summary>
/// <param name="Draft">Its extracted draft; null unless it is waiting for review.</param>
/// <param name="Date">The date it counts on: the draft's invoice date, else the local upload date (D-6).</param>
/// <param name="Estimate">The amount including VAT it is estimated at; null when it can't be estimated.</param>
public sealed record PendingDraft(ExtractedData? Draft, DateOnly Date, decimal? Estimate)
{
    /// <summary>True when <see cref="Date"/> is the upload date, because no invoice date was read.</summary>
    public bool DateIsUploadDate => Draft?.InvoiceDate is null;
}

/// <summary>
/// The one rule for reading a document that is still in the queue (reading, to review, or failed), so the
/// waiting list (<c>GET api/documents/waiting</c>) and the period summary (<c>api/periods</c>) agree on it.
/// </summary>
public static class PendingDrafts
{
    /// <summary>The statuses of a document still in the queue: reading, waiting for review, failed.</summary>
    public static readonly IReadOnlyList<string> Statuses = [OcrStatuses.Pending, OcrStatuses.PendingValidation, OcrStatuses.Failed];

    /// <summary>
    /// Reads a document in the queue. Only a document waiting for review has a draft: one still reading or
    /// failed is counted by its upload date with no estimate, even if an old draft is still stored after a
    /// failed retry.
    /// </summary>
    /// <param name="uploadedAt">The upload time as stored, in UTC.</param>
    /// <param name="localZone">The server's local time zone (<c>TimeProvider.LocalTimeZone</c>).</param>
    public static PendingDraft Read(string ocrStatus, string? extractedJson, DateTime uploadedAt, TimeZoneInfo localZone)
    {
        var draft = ocrStatus == OcrStatuses.PendingValidation ? Parse(extractedJson) : null;
        return new PendingDraft(draft, draft?.InvoiceDate ?? LocalDate(uploadedAt, localZone), Estimate(draft));
    }

    /// <summary>
    /// The extracted total, else pre-VAT + VAT when both were extracted; null (counted, not estimated) otherwise.
    /// Extracted lines are not summed: too unreliable for a figure.
    /// </summary>
    public static decimal? Estimate(ExtractedData? draft) =>
        draft?.Total ?? (draft?.Subtotal is { } subtotal && draft.VatAmount is { } vat ? subtotal + vat : null);

    /// <summary>Upload times are stored in UTC; the date shown and counted is the server's local one (D-6).</summary>
    public static DateOnly LocalDate(DateTime uploadedAt, TimeZoneInfo localZone) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(uploadedAt, DateTimeKind.Utc), localZone));

    /// <summary>The stored draft; null when there is none or it can't be read.</summary>
    private static ExtractedData? Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return null;
        try
        {
            return JsonSerializer.Deserialize<ExtractedData>(json);
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
