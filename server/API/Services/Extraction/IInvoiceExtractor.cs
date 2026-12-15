using API.DTOs.Documents;
using API.DTOs.Ocr;

namespace API.Services.Extraction;

/// <summary>
/// Extracts structured invoice data from a document. Implementations are provider specific
/// (Fake, Gemini); callers only depend on this interface and on <see cref="ExtractedData"/>.
/// </summary>
public interface IInvoiceExtractor
{
    /// <exception cref="InvoiceExtractionException">The provider could not extract the document.</exception>
    Task<ExtractedData> ExtractAsync(byte[] file, string mimeType, CancellationToken ct);
}

/// <summary>
/// An expected extraction failure. <see cref="FailureCode"/> says why, as a code the client words (Q-10);
/// <see cref="UserMessage"/> is safe to show to the end user (Hebrew, no internals); the exception message and
/// inner exception are for logs only.
/// </summary>
public class InvoiceExtractionException : Exception
{
    public const string DefaultUserMessage = "לא ניתן היה לעבד את המסמך. נסה שוב מאוחר יותר או הזן את הנתונים ידנית.";

    /// <summary>The message for <see cref="FailureCodes.ServiceUnavailable"/>: the provider may work again later.</summary>
    public const string ServiceUnavailableUserMessage = "שירות החילוץ האוטומטי אינו זמין כרגע. נסה שוב בעוד כמה דקות.";

    /// <summary>One of <see cref="FailureCodes"/>.</summary>
    public string FailureCode { get; }

    public string UserMessage { get; }

    /// <param name="failureCode">One of <see cref="FailureCodes"/>: every failure says why it happened.</param>
    public InvoiceExtractionException(string message, string failureCode, string? userMessage = null, Exception? inner = null)
        : base(message, inner)
    {
        FailureCode = failureCode;
        UserMessage = userMessage ?? DefaultUserMessage;
    }
}
