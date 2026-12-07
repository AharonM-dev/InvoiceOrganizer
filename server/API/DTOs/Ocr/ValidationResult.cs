namespace API.DTOs.Ocr;

/// <summary>
/// Success response of <c>POST api/ocr/validate</c>. Failures are returned as RFC 7807
/// ProblemDetails (400 with field errors, 404, 409) instead of this type.
/// </summary>
public class ValidationResult
{
    public bool IsValid { get; set; }
    public int? InvoiceId { get; set; }
}
