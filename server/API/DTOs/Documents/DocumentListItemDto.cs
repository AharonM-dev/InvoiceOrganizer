namespace API.DTOs.Documents;

/// <summary>
/// An uploaded document as listed by <c>GET api/documents</c> (the "awaiting review / failed" panel).
/// The stored file path is never exposed; the file is fetched by id through <c>GET api/documents/{id}/file</c>.
/// </summary>
public class DocumentListItemDto
{
    public int Id { get; set; }
    public DateTime UploadedAt { get; set; }
    public string Status { get; set; } = string.Empty;

    /// <summary>"pdf", "png", "jpg" or "tiff", so the client can pick an icon.</summary>
    public string FileType { get; set; } = string.Empty;

    /// <summary>User-facing (Hebrew) reason, only for failed documents.</summary>
    public string? ErrorMessage { get; set; }
}
