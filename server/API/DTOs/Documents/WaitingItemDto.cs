using System.Text.Json.Serialization;
using API.DTOs.Ocr;

namespace API.DTOs.Documents;

/// <summary>
/// Where a waiting document stands (spec §3: בקריאה → לבדיקה, or failed). Codes only (Q-10), in kebab-case like
/// the check and failure codes (D-20).
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<WaitingStatus>))]
public enum WaitingStatus
{
    /// <summary>Uploaded, extraction still running.</summary>
    [JsonStringEnumMemberName("reading")]
    Reading,

    /// <summary>Extracted, waiting for the user to review and approve it.</summary>
    [JsonStringEnumMemberName("to-review")]
    ToReview,

    /// <summary>Extraction failed: retry, or fill it in by hand.</summary>
    [JsonStringEnumMemberName("failed")]
    Failed,
}

/// <summary>Why extraction failed, as a code (Q-10).</summary>
public static class FailureCodes
{
    /// <summary>The file type can't be extracted automatically.</summary>
    public const string UnsupportedFile = "unsupported-file";

    /// <summary>The extraction service was unavailable or timed out; retrying later may work.</summary>
    public const string ServiceUnavailable = "service-unavailable";

    /// <summary>Anything else: the document could not be read.</summary>
    public const string Unreadable = "unreadable";
}

/// <summary>
/// One item of "מחכה לך" (<c>GET api/documents/waiting</c>, spec §4.1 area 1): a document that is still being read,
/// waiting for review, or failed, shown as one invoice. Codes and facts only; the client owns the wording.
/// </summary>
public class WaitingItemDto
{
    /// <summary>The uploaded document's id: open it for review, retry it or reject it by this id.</summary>
    public int Id { get; set; }

    public WaitingStatus Status { get; set; }

    /// <summary>The supplier name extracted from the document; null while reading, after a failure, or when none was found.</summary>
    public string? SupplierName { get; set; }

    /// <summary>
    /// Estimated amount including VAT, from extraction: the extracted total, else pre-VAT + VAT when both were
    /// extracted (the same rule as the period summary's pending estimate). Null when unknown.
    /// </summary>
    public decimal? EstimatedTotal { get; set; }

    /// <summary>The extracted invoice date, else the upload date (local), as for the period it counts in.</summary>
    public DateOnly Date { get; set; }

    /// <summary>True when <see cref="Date"/> is the upload date because no invoice date was extracted.</summary>
    public bool DateIsUploadDate { get; set; }

    /// <summary>When the file was uploaded (UTC); the list is newest first by it.</summary>
    public DateTime UploadedAt { get; set; }

    /// <summary>"pdf", "png", "jpg" or "tiff", so the client can pick an icon.</summary>
    public string FileType { get; set; } = string.Empty;

    /// <summary>How many checks the draft raised ("2 דברים לבדוק"); 0 means "הכול תואם".</summary>
    public int CheckCount { get; set; }

    /// <summary>The checks, as codes with their values (<see cref="CheckCodes"/>). Empty unless <see cref="WaitingStatus.ToReview"/>.</summary>
    public IReadOnlyList<ExtractionCheck> Checks { get; set; } = [];

    /// <summary>One of <see cref="FailureCodes"/>; only for <see cref="WaitingStatus.Failed"/>.</summary>
    public string? FailureCode { get; set; }
}
