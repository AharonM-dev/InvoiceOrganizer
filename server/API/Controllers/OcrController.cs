using System.Text.Json;
using API.Constants;
using API.Data;
using API.DTOs.Ocr;
using API.Entities;
using API.Extensions;
using API.Services;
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

            var errors = ValidateInput(data);
            if (errors.ErrorCount > 0)
                return ValidationProblem(errors);

            var supplier = await _supplierResolver.ResolveAsync(
                userId, data.SupplierId, SupplierResolver.ParseSupNum(data.SupplierTaxId), data.SupplierName);
            if (supplier == null)
            {
                errors.AddModelError("Supplier", data.SupplierId.HasValue
                    ? "הספק שנבחר לא נמצא או אינו שייך למשתמש זה."
                    : "הספק שזוהה עדיין לא קיים ברשימת הספקים שלך. צור אותו (\"ספק חדש\") או בחר ספק מהרשימה.");
                return ValidationProblem(errors);
            }

            var forbidden = await _categoryAuthorization
                .GetForbiddenCategoryIdsAsync(userId, data.Items.Select(i => i.CategoryId!.Value));
            if (forbidden.Count > 0)
            {
                errors.AddModelError("Items", $"קטגוריות לא זמינות: {string.Join(", ", forbidden)}");
                return ValidationProblem(errors);
            }

            await using var transaction = await _context.Database.BeginTransactionAsync();

            // Claim the document atomically so two concurrent saves cannot both create an invoice.
            var claimed = await _context.UploadedDocuments
                .Where(d => d.Id == doc.Id && d.OcrStatus == OcrStatuses.PendingValidation)
                .ExecuteUpdateAsync(s => s.SetProperty(d => d.OcrStatus, OcrStatuses.Saved));
            if (claimed == 0)
                return NotPendingValidation(OcrStatuses.Saved);

            var invoice = CreateInvoice(data, doc, supplier);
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
            // when there is no match the review screen offers to create one from the extracted details.
            if (extracted.SupplierId == null)
            {
                var match = await _supplierResolver.FindExistingAsync(
                    userId, SupplierResolver.ParseSupNum(extracted.SupplierTaxId), extracted.SupplierName);
                extracted.SupplierId = match?.Id;
            }

            return Ok(extracted);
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

        private static ModelStateDictionary ValidateInput(ExtractedData data)
        {
            var errors = new ModelStateDictionary();

            if (data.InvoiceDate == null)
                errors.AddModelError(nameof(ExtractedData.InvoiceDate), "יש להזין תאריך חשבונית.");

            if (string.IsNullOrWhiteSpace(data.InvoiceNumber))
                errors.AddModelError(nameof(ExtractedData.InvoiceNumber), "יש להזין מספר חשבונית.");

            if (data.Items.Count == 0)
                errors.AddModelError(nameof(ExtractedData.Items), "יש לכלול לפחות פריט אחד.");
            else if (data.Items.Any(i => i.CategoryId == null))
                errors.AddModelError(nameof(ExtractedData.Items), "יש לבחור קטגוריה לכל פריט.");
            else if (data.Items.Any(i => i.Quantity < 1))
                errors.AddModelError(nameof(ExtractedData.Items), "הכמות בכל פריט חייבת להיות לפחות 1.");

            return errors;
        }

        private static Invoice CreateInvoice(ExtractedData data, UploadedDocument doc, Supplier supplier)
        {
            var invoice = new Invoice
            {
                SupplierId = supplier.Id,
                UserId = doc.UserId ?? string.Empty,
                InvoiceNumber = data.InvoiceNumber!.Trim(),
                InvoiceDate = data.InvoiceDate!.Value,
                FilePath = doc.FilePath
            };

            foreach (var item in data.Items)
            {
                invoice.Items.Add(new InvoiceItem
                {
                    Name = item.Name.Trim(),
                    // InvoiceItem.Price is the unit price; Invoice.Total = Σ Price × Quantity.
                    Price = item.UnitPrice,
                    Quantity = item.Quantity,
                    CategoryId = item.CategoryId!.Value
                });
            }

            invoice.ReCalculateTotal();
            return invoice;
        }
    }
}
