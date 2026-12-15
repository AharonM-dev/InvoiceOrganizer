using System.Text.Json;
using API.Constants;
using API.Data;
using API.DTOs.Ocr;
using API.Entities;
using API.Extensions;
using API.Services;
using API.Services.Invoices;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;

namespace API.Controllers
{
    /// <summary>
    /// Review step of the extraction pipeline: read a draft, then save it as an invoice.
    /// Every error is an RFC 7807 ProblemDetails: 400 (with per-field <c>errors</c>), 404 or 409.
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

        public OcrController(AppDbContext context,
                             CategoryAuthorization categoryAuthorization,
                             SupplierResolver supplierResolver)
        {
            _context = context;
            _categoryAuthorization = categoryAuthorization;
            _supplierResolver = supplierResolver;
        }

        /// <summary>Validates a reviewed draft and saves it as an invoice (once per document).</summary>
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

            if (doc.OcrStatus != OcrStatuses.PendingValidation)
                return NotPendingValidation(doc.OcrStatus);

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
                return SupplierProblem(errors, resolution.ErrorCode!);

            // The first category saved with a supplier becomes its default (spec §5.3).
            SupplierResolver.RememberFirstCategory(supplier, input.CategoryId);

            await using var transaction = await _context.Database.BeginTransactionAsync();

            // Claim the document atomically so two concurrent saves cannot both create an invoice.
            var claimed = await _context.UploadedDocuments
                .Where(d => d.Id == doc.Id && d.OcrStatus == OcrStatuses.PendingValidation)
                .ExecuteUpdateAsync(s => s.SetProperty(d => d.OcrStatus, OcrStatuses.Saved));
            if (claimed == 0)
                return NotPendingValidation(OcrStatuses.Saved);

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
                return NotPendingValidation(doc.OcrStatus);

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

        /// <summary>
        /// A 400 for the supplier, with a <c>code</c> the client can word itself (Q-10)
        /// next to today's Hebrew message.
        /// </summary>
        private ActionResult SupplierProblem(ModelStateDictionary errors, string code)
        {
            errors.AddModelError("Supplier", code == SupplierResolver.NotFoundCode
                ? "הספק שנבחר לא נמצא או אינו שייך למשתמש זה."
                : "לא זוהה שם ספק במסמך. בחר ספק מהרשימה או צור ספק חדש.");

            var problem = ProblemDetailsFactory.CreateValidationProblemDetails(HttpContext, errors);
            problem.Extensions["code"] = code;
            return ValidationProblem(problem);
        }

        private ObjectResult DocumentNotFound() =>
            Problem(statusCode: StatusCodes.Status404NotFound,
                    title: "Document not found",
                    detail: "המסמך לא נמצא.");

        private ObjectResult NotPendingValidation(string status) =>
            Problem(statusCode: StatusCodes.Status409Conflict,
                    title: "Document is not awaiting review",
                    detail: status switch
                    {
                        OcrStatuses.Saved => "החשבונית כבר נשמרה. לא ניתן לשמור את אותו מסמך פעמיים.",
                        OcrStatuses.Failed => "עיבוד המסמך נכשל, ולכן אין טיוטה לשמירה.",
                        OcrStatuses.Rejected => "המסמך נדחה, ולכן לא ניתן לשמור אותו כחשבונית.",
                        _ => "המסמך עדיין בעיבוד. נסה שוב בעוד רגע."
                    });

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
}
