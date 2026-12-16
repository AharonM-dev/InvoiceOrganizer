using API.Constants;
using API.Data;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.Extensions;
using API.Services;
using API.Services.Documents;
using API.Services.Extraction;
using API.Services.Invoices;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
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
    TimeProvider time,
    IOptions<AllocationNumberOptions> allocation) : ControllerBase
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
            .Where(d => d.UserId == userId && PendingDrafts.Statuses.Contains(d.OcrStatus))
            .OrderByDescending(d => d.UploadedAt).ThenByDescending(d => d.Id)
            .Select(d => new { d.Id, d.UploadedAt, d.OcrStatus, d.FilePath, d.ExtractedJson, d.FailureCode })
            .ToListAsync();

        var today = DateOnly.FromDateTime(time.GetLocalNow().DateTime);
        // The same rule the period summary counts it by: only a document waiting for review has a draft.
        var pending = docs.Select(d => PendingDrafts.Read(d.OcrStatus, d.ExtractedJson, d.UploadedAt, time.LocalTimeZone)).ToList();
        var drafts = pending.Select(p => p.Draft).OfType<ExtractedData>().ToList();
        await MatchSuppliersAsync(drafts, userId);
        var duplicates = await DuplicateInvoices.FindAllAsync(db, userId, drafts.Select(d => (d.SupplierId, d.InvoiceNumber)));

        return docs.Select((d, index) =>
        {
            var draft = pending[index].Draft;
            // Checked now rather than read from the draft: older drafts have no codes, and date checks ("in the
            // future") follow today. Checked as the invoice screen checks it, so the count here is the one the opened
            // invoice shows (B4): with the supplier it pre-selects, then the duplicate check (D-30, A1).
            var checks = draft is null ? [] : ExtractedDataValidator.Check(draft, today, allocation.Value);
            if (draft is { SupplierId: { } supplierId } && DuplicateInvoices.Key(draft.InvoiceNumber) is { } number &&
                duplicates.TryGetValue((supplierId, number), out var duplicateOf))
                checks.Add(DuplicateInvoices.CheckFor(duplicateOf)!);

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
                EstimatedTotal = pending[index].Estimate,
                Date = pending[index].Date,
                DateIsUploadDate = pending[index].DateIsUploadDate,
                UploadedAt = DateTime.SpecifyKind(d.UploadedAt, DateTimeKind.Utc),
                FileType = AllowedFileTypes.TryGetValue(Path.GetExtension(d.FilePath), out var t) ? t.FileType : "",
                CheckCount = checks.Count,
                Checks = checks,
                // Stored by the worker (and backfilled for older rows); a failure with none is "unreadable".
                FailureCode = d.OcrStatus == OcrStatuses.Failed ? d.FailureCode ?? FailureCodes.Unreadable : null,
            };
        }).ToList();
    }

    /// <summary>
    /// Sets each draft's supplier the way <c>GET api/ocr/draft</c> pre-selects it (<see cref="SupplierResolver.FindExistingAsync"/>:
    /// by tax id, then by trimmed name), with one query for the whole list. A supplier from the list has its ח.פ. on
    /// file, so the check skips it, as the invoice screen does (B4).
    /// </summary>
    private async Task MatchSuppliersAsync(List<ExtractedData> drafts, string userId)
    {
        if (drafts.All(d => d.SupplierId is not null))
            return;

        var suppliers = await db.Suppliers.AsNoTracking()
            .Where(s => s.UserId == userId)
            .OrderBy(s => s.Id)
            .Select(s => new { s.Id, s.TaxId, s.Name })
            .ToListAsync();

        foreach (var draft in drafts.Where(d => d.SupplierId is null))
        {
            var taxId = TaxIds.Normalize(draft.SupplierTaxId);
            var name = draft.SupplierName?.Trim();
            draft.SupplierId = (taxId is null ? null : suppliers.FirstOrDefault(s => s.TaxId == taxId))?.Id
                ?? (string.IsNullOrEmpty(name) ? null : suppliers.FirstOrDefault(s => s.Name.Trim() == name))?.Id;
        }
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
                .SetProperty(d => d.ProcessingError, (string?)null)
                .SetProperty(d => d.FailureCode, (string?)null));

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

    private ObjectResult DocumentNotFound() =>
        Problem(statusCode: StatusCodes.Status404NotFound,
                title: "Document not found",
                detail: "המסמך לא נמצא.");
}
