using System.Text.Json;
using API.Constants;
using API.Data;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.Entities;
using API.Extensions;
using API.Services;
using API.Services.Extraction;
using API.Services.Invoices;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace API.Controllers
{
    /// <summary>
    /// Review step of the extraction pipeline: read a draft, then save it as an invoice. A document whose read
    /// failed can be saved too, filled by hand (spec §4.3 "מלא ידנית").
    /// Every error is an RFC 7807 ProblemDetails: 400 (with per-field <c>errors</c>), 404 or 409.
    /// A 409 carries a <c>code</c> (<see cref="DraftConflictCodes"/>) next to its Hebrew <c>detail</c>.
    /// Messages are user-facing, so they are in Hebrew.
    /// </summary>
    [Authorize]
    [Route("api/[controller]")]
    [ApiController]
    public class OcrController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly CategoryAuthorization _categoryAuthorization;
        private readonly SupplierResolver _supplierResolver;
        private readonly TimeProvider _time;
        private readonly AllocationNumberOptions _allocation;

        public OcrController(AppDbContext context,
                             CategoryAuthorization categoryAuthorization,
                             SupplierResolver supplierResolver,
                             TimeProvider time,
                             IOptions<AllocationNumberOptions> allocation)
        {
            _context = context;
            _categoryAuthorization = categoryAuthorization;
            _supplierResolver = supplierResolver;
            _time = time;
            _allocation = allocation.Value;
        }

        /// <summary>
        /// Validates a reviewed draft, or a failed document filled by hand, and saves it as an invoice
        /// (once per document).
        /// </summary>
        [HttpPost("validate")]
        [ProducesResponseType<ValidationResult>(StatusCodes.Status200OK)]
        [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
        [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
        [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
        public async Task<ActionResult<ValidationResult>> ValidateExtractedData([FromBody] ExtractedData data)
        {
            var userId = User.GetUserId();

            var doc = await _context.UploadedDocuments
                .FirstOrDefaultAsync(d => d.Id == data.UploadedDocumentId && d.UserId == userId);
            if (doc == null)
                return DocumentNotFound();

            if (!CanSave(doc.OcrStatus))
                return await NotAvailableAsync(doc.Id, userId);

            // Same rules as manual entry and editing (InvoicesController).
            var input = data.ToInput();
            var errors = InvoiceInputValidator.Validate(input);
            if (errors.ErrorCount > 0)
                return ValidationProblem(errors);

            var forbidden = await _categoryAuthorization
                .GetForbiddenCategoryIdsAsync(userId, input.CategoryIds());
            if (forbidden.Count > 0)
            {
                errors.AddModelError("Items", $"קטגוריות לא זמינות: {string.Join(", ", forbidden)}");
                return ValidationProblem(errors);
            }

            // Matches by tax id, then name; a supplier that doesn't exist yet is created with the invoice (Q-09).
            var resolution = await _supplierResolver.ResolveOrCreateAsync(
                userId, data.SupplierId, data.SupplierTaxId, data.SupplierName);
            if (resolution.Supplier is not { } supplier)
                return this.SupplierProblem(errors, resolution.ErrorCode!);

            // The first category saved with a supplier becomes its default (spec §5.3).
            SupplierResolver.RememberFirstCategory(supplier, input.CategoryId);

            await using var transaction = await _context.Database.BeginTransactionAsync();

            // Claim the document atomically so two concurrent saves cannot both create an invoice, and a document
            // retried meanwhile (Pending again) is not saved under the reader. A failed document's stored draft, if
            // any, is stale (left by an earlier read), so it is cleared: the invoice was typed, not extracted, and
            // its field sources stay null.
            var claimed = await _context.UploadedDocuments
                .Where(d => d.Id == doc.Id &&
                            (d.OcrStatus == OcrStatuses.PendingValidation || d.OcrStatus == OcrStatuses.Failed))
                .ExecuteUpdateAsync(s => s
                    .SetProperty(d => d.ExtractedJson, d => d.OcrStatus == OcrStatuses.Failed ? null : d.ExtractedJson)
                    .SetProperty(d => d.OcrStatus, OcrStatuses.Saved));
            if (claimed == 0)
                return await NotAvailableAsync(doc.Id, userId);

            // One SaveChanges inserts a new supplier together with the invoice.
            var invoice = CreateInvoice(input, doc, supplier);
            _context.Invoices.Add(invoice);
            await _context.SaveChangesAsync();
            await transaction.CommitAsync();

            return Ok(new ValidationResult { IsValid = true, InvoiceId = invoice.Id });
        }

        [HttpGet("draft/{documentId:int}")]
        [ProducesResponseType<ExtractedData>(StatusCodes.Status200OK)]
        [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
        [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
        public async Task<ActionResult<ExtractedData>> GetDraft(int documentId)
        {
            var userId = User.GetUserId();
            var doc = await _context.UploadedDocuments
                .FirstOrDefaultAsync(d => d.Id == documentId && d.UserId == userId);

            if (doc == null)
                return DocumentNotFound();

            // Only a document awaiting review has an editable draft; a saved one must not reopen as a form.
            if (doc.OcrStatus != OcrStatuses.PendingValidation || string.IsNullOrWhiteSpace(doc.ExtractedJson))
                return await NotAvailableAsync(doc.Id, userId);

            ExtractedData? extracted;
            try
            {
                extracted = JsonSerializer.Deserialize<ExtractedData>(doc.ExtractedJson);
            }
            catch (JsonException)
            {
                extracted = null;
            }

            if (extracted == null)
                return Problem(statusCode: StatusCodes.Status500InternalServerError,
                               title: "Corrupted draft",
                               detail: "נתוני הטיוטה פגומים. יש להעלות את המסמך מחדש.");

            // Checked again rather than read as stored, as the waiting list does, so the two always agree: date
            // checks follow today, and the allocation-number schedule follows the settings.
            ExtractedDataValidator.Recheck(extracted, LocalToday(), _allocation);

            // Pre-select an existing supplier (by tax id, then by name). The user can still change it;
            // when there is no match, saving creates the supplier from the extracted details.
            if (extracted.SupplierId == null)
            {
                var match = await _supplierResolver.FindExistingAsync(
                    userId, extracted.SupplierTaxId, extracted.SupplierName);
                extracted.SupplierId = match?.Id;

                // The invoice category defaults from the supplier.
                extracted.CategoryId ??= match?.DefaultCategoryId;
            }

            return Ok(extracted);
        }

        private ObjectResult DocumentNotFound() =>
            Problem(statusCode: StatusCodes.Status404NotFound,
                    title: "Document not found",
                    detail: "המסמך לא נמצא.");

        /// <summary>A document awaiting review, or one whose read failed and is filled by hand.</summary>
        private static bool CanSave(string status) =>
            status is OcrStatuses.PendingValidation or OcrStatuses.Failed;

        private DateOnly LocalToday() => DateOnly.FromDateTime(_time.GetLocalNow().DateTime);

        /// <summary>
        /// The 409 for a document with no draft to read or save, by its current status: a <c>code</c>
        /// (<see cref="DraftConflictCodes"/>), with <c>failureCode</c> for a failed read and <c>invoiceId</c> for a
        /// saved document, next to today's Hebrew <c>detail</c>. The status is read again, so a save that lost a
        /// race reports what the document is now.
        /// </summary>
        private async Task<ObjectResult> NotAvailableAsync(int documentId, string userId)
        {
            var doc = await _context.UploadedDocuments.AsNoTracking()
                .Where(d => d.Id == documentId && d.UserId == userId)
                .Select(d => new { d.OcrStatus, d.FailureCode })
                .FirstAsync();

            var problem = ProblemDetailsFactory.CreateProblemDetails(HttpContext,
                statusCode: StatusCodes.Status409Conflict,
                title: "Document is not awaiting review",
                detail: doc.OcrStatus switch
                {
                    OcrStatuses.Saved => "החשבונית כבר נשמרה. לא ניתן לשמור את אותו מסמך פעמיים.",
                    OcrStatuses.Failed => "עיבוד המסמך נכשל, ולכן אין טיוטה לשמירה.",
                    OcrStatuses.Rejected => "המסמך נדחה, ולכן לא ניתן לשמור אותו כחשבונית.",
                    _ => "המסמך עדיין בעיבוד. נסה שוב בעוד רגע."
                });

            switch (doc.OcrStatus)
            {
                case OcrStatuses.Saved:
                    problem.Extensions["code"] = DraftConflictCodes.Saved;
                    // Null when the invoice was deleted since.
                    problem.Extensions["invoiceId"] = await _context.Invoices.AsNoTracking()
                        .Where(i => i.UploadedDocumentId == documentId && i.UserId == userId)
                        .Select(i => (int?)i.Id)
                        .FirstOrDefaultAsync();
                    break;
                case OcrStatuses.Failed:
                    problem.Extensions["code"] = DraftConflictCodes.Failed;
                    // As the waiting list: a failure stored with no code is "unreadable".
                    problem.Extensions["failureCode"] = doc.FailureCode ?? FailureCodes.Unreadable;
                    break;
                case OcrStatuses.Rejected:
                    problem.Extensions["code"] = DraftConflictCodes.Rejected;
                    break;
                default:
                    // Pending, or awaiting review with no stored draft yet.
                    problem.Extensions["code"] = DraftConflictCodes.Reading;
                    break;
            }

            return new ObjectResult(problem) { StatusCode = StatusCodes.Status409Conflict };
        }

        /// <summary>
        /// A reviewed upload is saved as approved (G3 adds the pending-review queue), linked to its
        /// uploaded document, with the document's printed subtotal / VAT / total kept next to the line sum.
        /// </summary>
        private static Invoice CreateInvoice(InvoiceInput input, UploadedDocument doc, Supplier supplier)
        {
            var invoice = new Invoice
            {
                // The navigation, not the id: a supplier created on this save has no id yet.
                Supplier = supplier,
                UserId = doc.UserId ?? string.Empty,
                Status = InvoiceStatus.Approved,
                UploadedDocumentId = doc.Id,
                FilePath = doc.FilePath
            };

            input.ApplyTo(invoice);
            return invoice;
        }
    }

    /// <summary>Why <c>GET api/ocr/draft/{id}</c> or <c>POST api/ocr/validate</c> answered 409: the 409's <c>code</c>.</summary>
    public static class DraftConflictCodes
    {
        /// <summary>The document is still being read (or read again after a retry).</summary>
        public const string Reading = "reading";

        /// <summary>The read failed: the 409 also carries <c>failureCode</c>; the document can be filled by hand.</summary>
        public const string Failed = "failed";

        /// <summary>Already saved: the 409 also carries <c>invoiceId</c>.</summary>
        public const string Saved = "saved";

        public const string Rejected = "rejected";
    }
}
