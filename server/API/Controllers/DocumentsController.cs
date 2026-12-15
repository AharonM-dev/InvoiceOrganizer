using System.Text.Json;
using API.Constants;
using API.Data;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.Extensions;
using API.Services;
using API.Services.Extraction;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Net.Http.Headers;

namespace API.Controllers;

/// <summary>
/// Uploaded documents: the original file (for the viewer), the "awaiting review / failed" list,
/// the waiting list of the new home ("מחכה לך"), and the reject / retry actions.
/// Uploaded files are never served as static files. They are only reachable here, with a JWT,
/// and only by their owner. A document owned by someone else returns 404 (never 403), so its
/// existence is not revealed.
/// </summary>
[Authorize]
[ApiController]
[Route("api/[controller]")]
public class DocumentsController(
    AppDbContext db,
    IWebHostEnvironment env,
    IBackgroundTaskQueue queue,
    OcrWorker ocrWorker,
    TimeProvider time) : ControllerBase
{
    // Closed list: anything else stored on disk is never served.
    private static readonly Dictionary<string, (string ContentType, string FileType)> AllowedFileTypes =
        new(StringComparer.OrdinalIgnoreCase)
        {
            [".pdf"] = ("application/pdf", "pdf"),
            [".png"] = ("image/png", "png"),
            [".jpg"] = ("image/jpeg", "jpg"),
            [".jpeg"] = ("image/jpeg", "jpg"),
            [".tif"] = ("image/tiff", "tiff"),
            [".tiff"] = ("image/tiff", "tiff"),
        };

    private static readonly string[] DefaultListStatuses = [OcrStatuses.PendingValidation, OcrStatuses.Failed];

    // Everything still waiting for the user, as the period state counts it (PeriodsController).
    private static readonly string[] WaitingStatuses = [OcrStatuses.Pending, OcrStatuses.PendingValidation, OcrStatuses.Failed];

    /// <summary>Lists the user's documents in the given statuses (comma separated), newest first.</summary>
    [HttpGet]
    [ProducesResponseType<List<DocumentListItemDto>>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<List<DocumentListItemDto>>> GetDocuments([FromQuery] string? status)
    {
        string[] statuses = DefaultListStatuses;
        if (!string.IsNullOrWhiteSpace(status))
        {
            var requested = status.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            var unknown = requested.Where(s => !OcrStatuses.All.Contains(s)).ToList();
            if (unknown.Count > 0)
                return Problem(statusCode: StatusCodes.Status400BadRequest,
                               title: "Unknown status",
                               detail: $"סטטוס לא מוכר: {string.Join(", ", unknown)}");
            statuses = requested.Distinct().ToArray();
        }

        var userId = User.GetUserId();
        var docs = await db.UploadedDocuments.AsNoTracking()
            .Where(d => d.UserId == userId && statuses.Contains(d.OcrStatus))
            .OrderByDescending(d => d.UploadedAt)
            .Take(100)
            .Select(d => new { d.Id, d.UploadedAt, d.OcrStatus, d.FilePath, d.ProcessingError })
            .ToListAsync();

        return docs.Select(d => new DocumentListItemDto
        {
            Id = d.Id,
            UploadedAt = DateTime.SpecifyKind(d.UploadedAt, DateTimeKind.Utc),
            Status = d.OcrStatus,
            FileType = AllowedFileTypes.TryGetValue(Path.GetExtension(d.FilePath), out var t) ? t.FileType : "",
            ErrorMessage = d.OcrStatus == OcrStatuses.Failed ? FriendlyError(d.ProcessingError) : null
        }).ToList();
    }

    /// <summary>
    /// The waiting list (spec §3, §4.1 area 1): every document still being read, waiting for review or failed,
    /// across all periods, newest first, each as one item with its supplier, estimated total and check codes.
    /// A new endpoint, so <c>GET api/documents</c> stays as the current client uses it.
    /// </summary>
    [HttpGet("waiting")]
    [ProducesResponseType<List<WaitingItemDto>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<List<WaitingItemDto>>> GetWaiting()
    {
        var userId = User.GetUserId();
        var docs = await db.UploadedDocuments.AsNoTracking()
            .Where(d => d.UserId == userId && WaitingStatuses.Contains(d.OcrStatus))
            .OrderByDescending(d => d.UploadedAt).ThenByDescending(d => d.Id)
            .Select(d => new { d.Id, d.UploadedAt, d.OcrStatus, d.FilePath, d.ExtractedJson, d.ProcessingError })
            .ToListAsync();

        var today = DateOnly.FromDateTime(time.GetLocalNow().DateTime);
        return docs.Select(d =>
        {
            // Only a document waiting for review has a draft; a failed retry may still hold an old one.
            var draft = d.OcrStatus == OcrStatuses.PendingValidation ? ReadDraft(d.ExtractedJson) : null;
            // Checked now rather than read from the draft: older drafts have no codes, and date checks
            // ("in the future") follow today.
            var checks = draft is null ? [] : ExtractedDataValidator.Check(draft, today);
            return new WaitingItemDto
            {
                Id = d.Id,
                Status = d.OcrStatus switch
                {
                    OcrStatuses.Pending => WaitingStatus.Reading,
                    OcrStatuses.PendingValidation => WaitingStatus.ToReview,
                    _ => WaitingStatus.Failed,
                },
                SupplierName = string.IsNullOrWhiteSpace(draft?.SupplierName) ? null : draft.SupplierName.Trim(),
                EstimatedTotal = draft?.Total ?? (draft?.Subtotal is { } subtotal && draft.VatAmount is { } vat ? subtotal + vat : null),
                Date = draft?.InvoiceDate ?? LocalDate(d.UploadedAt),
                DateIsUploadDate = draft?.InvoiceDate is null,
                UploadedAt = DateTime.SpecifyKind(d.UploadedAt, DateTimeKind.Utc),
                FileType = AllowedFileTypes.TryGetValue(Path.GetExtension(d.FilePath), out var t) ? t.FileType : "",
                CheckCount = checks.Count,
                Checks = checks,
                FailureCode = d.OcrStatus == OcrStatuses.Failed ? FailureCodeOf(d.ProcessingError) : null,
            };
        }).ToList();
    }

    /// <summary>Streams the original file of an uploaded document, for inline viewing.</summary>
    [HttpGet("{id:int}/file")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetFile(int id)
    {
        var userId = User.GetUserId();
        var filePath = await db.UploadedDocuments.AsNoTracking()
            .Where(d => d.Id == id && d.UserId == userId)
            .Select(d => d.FilePath)
            .FirstOrDefaultAsync();

        return ServeFile(filePath, $"document-{id}");
    }

    /// <summary>Streams the original file a saved invoice was created from.</summary>
    [HttpGet("by-invoice/{invoiceId:int}/file")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetInvoiceFile(int invoiceId)
    {
        var userId = User.GetUserId();
        var filePath = await db.Invoices.AsNoTracking()
            .Where(i => i.Id == invoiceId && i.UserId == userId)
            .Select(i => i.FilePath)
            .FirstOrDefaultAsync();

        return ServeFile(filePath, $"invoice-{invoiceId}");
    }

    /// <summary>Rejects a document awaiting review (or a failed one); it leaves the pending list.</summary>
    [HttpPost("{id:int}/reject")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Reject(int id)
    {
        var userId = User.GetUserId();

        // Conditional update, so a document saved concurrently is never flipped to Rejected.
        var updated = await db.UploadedDocuments
            .Where(d => d.Id == id && d.UserId == userId &&
                        (d.OcrStatus == OcrStatuses.PendingValidation || d.OcrStatus == OcrStatuses.Failed))
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.OcrStatus, OcrStatuses.Rejected));

        if (updated > 0)
            return NoContent();

        var current = await CurrentStatusAsync(id, userId);
        return current == null
            ? DocumentNotFound()
            : Problem(statusCode: StatusCodes.Status409Conflict,
                      title: "Document cannot be rejected",
                      detail: current switch
                      {
                          OcrStatuses.Saved => "החשבונית כבר נשמרה, ולכן לא ניתן לדחות את המסמך.",
                          OcrStatuses.Rejected => "המסמך כבר נדחה.",
                          _ => "המסמך עדיין בעיבוד. נסה שוב בעוד רגע."
                      });
    }

    /// <summary>Re-queues a failed document for extraction.</summary>
    [HttpPost("{id:int}/retry")]
    [ProducesResponseType<DocumentListItemDto>(StatusCodes.Status202Accepted)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Retry(int id)
    {
        var userId = User.GetUserId();

        // Only Failed → Pending, claimed atomically so a double click queues the document once.
        var updated = await db.UploadedDocuments
            .Where(d => d.Id == id && d.UserId == userId && d.OcrStatus == OcrStatuses.Failed)
            .ExecuteUpdateAsync(s => s
                .SetProperty(d => d.OcrStatus, OcrStatuses.Pending)
                .SetProperty(d => d.ProcessingError, (string?)null));

        if (updated == 0)
        {
            var current = await CurrentStatusAsync(id, userId);
            return current == null
                ? DocumentNotFound()
                : Problem(statusCode: StatusCodes.Status409Conflict,
                          title: "Document cannot be retried",
                          detail: "ניתן לנסות שוב רק מסמך שהעיבוד שלו נכשל.");
        }

        // Same pattern as UploadController: the worker runs the extraction in the background.
        await queue.QueueBackgroundWorkItemAsync(token => new ValueTask(ocrWorker.ProcessDocumentAsync(id, token)));

        var doc = await db.UploadedDocuments.AsNoTracking().FirstAsync(d => d.Id == id);
        return Accepted(new DocumentListItemDto
        {
            Id = doc.Id,
            UploadedAt = DateTime.SpecifyKind(doc.UploadedAt, DateTimeKind.Utc),
            Status = doc.OcrStatus,
            FileType = AllowedFileTypes.TryGetValue(Path.GetExtension(doc.FilePath), out var t) ? t.FileType : ""
        });
    }

    private IActionResult ServeFile(string? storedPath, string downloadName)
    {
        var webRoot = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
        if (!UploadPaths.TryResolve(webRoot, storedPath, out var fullPath) || !System.IO.File.Exists(fullPath))
            return DocumentNotFound();

        var extension = Path.GetExtension(fullPath);
        if (!AllowedFileTypes.TryGetValue(extension, out var type))
            return DocumentNotFound();

        Response.Headers[HeaderNames.XContentTypeOptions] = "nosniff";
        Response.Headers[HeaderNames.CacheControl] = "private, no-store";
        Response.Headers[HeaderNames.ContentDisposition] =
            new ContentDispositionHeaderValue("inline") { FileName = downloadName + extension.ToLowerInvariant() }
                .ToString();

        return PhysicalFile(fullPath, type.ContentType);
    }

    private Task<string?> CurrentStatusAsync(int id, string userId) =>
        db.UploadedDocuments.AsNoTracking()
            .Where(d => d.Id == id && d.UserId == userId)
            .Select(d => d.OcrStatus)
            .FirstOrDefaultAsync();

    // The worker stores a safe Hebrew message; anything else (e.g. rows written by older versions,
    // which stored raw exception text) is replaced with the generic message.
    private static string FriendlyError(string? processingError) =>
        !string.IsNullOrWhiteSpace(processingError) && processingError.Any(c => c is >= '֐' and <= '׿')
            ? processingError
            : InvoiceExtractionException.DefaultUserMessage;

    /// <summary>The stored draft; null when there is none or it can't be read.</summary>
    private static ExtractedData? ReadDraft(string? json)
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

    /// <summary>Upload times are stored in UTC; the date shown is the server's local one (as for periods, D-6).</summary>
    private DateOnly LocalDate(DateTime utc) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), time.LocalTimeZone));

    /// <summary>
    /// The failure code for the message the worker stored. Only the user message is stored today, so the two
    /// specific failures the extractor reports are recognised by their text; anything else is "unreadable".
    /// </summary>
    private static string FailureCodeOf(string? processingError) => processingError switch
    {
        not null when processingError.StartsWith("סוג הקובץ אינו נתמך", StringComparison.Ordinal) => FailureCodes.UnsupportedFile,
        not null when processingError.StartsWith("שירות החילוץ האוטומטי אינו זמין", StringComparison.Ordinal) => FailureCodes.ServiceUnavailable,
        _ => FailureCodes.Unreadable,
    };

    private ObjectResult DocumentNotFound() =>
        Problem(statusCode: StatusCodes.Status404NotFound,
                title: "Document not found",
                detail: "המסמך לא נמצא.");
}
