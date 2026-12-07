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
/// An expected extraction failure. <see cref="UserMessage"/> is safe to show to the end user
/// (Hebrew, no internals); the exception message and inner exception are for logs only.
/// </summary>
public class InvoiceExtractionException : Exception
{
    public const string DefaultUserMessage = "לא ניתן היה לעבד את המסמך. נסה שוב מאוחר יותר או הזן את הנתונים ידנית.";

    public string UserMessage { get; }

    public InvoiceExtractionException(string message, string? userMessage = null, Exception? inner = null)
        : base(message, inner)
    {
        UserMessage = userMessage ?? DefaultUserMessage;
    }
}
