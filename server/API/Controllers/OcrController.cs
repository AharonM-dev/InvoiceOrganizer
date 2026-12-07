using API.Data;
using API.DTOs.Ocr;
using API.Entities;
using API.Services;
using API.Extensions;
using API.Constants;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;


namespace API.Controllers
{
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

        [HttpPost("validate")]
        public async Task<ActionResult<ValidationResult>> ValidateExtractedData(
            [FromBody] ExtractedData data)
        {
            var result = ValidateExtractedDataInput(data);

            if (!result.IsValid)
                return Ok(result);

            var userId = User.GetUserId();
            var doc = await _context.UploadedDocuments
                .Include(d => d.User)
                .FirstOrDefaultAsync(d => d.Id == data.UploadedDocumentId && d.UserId == userId);

            if (doc == null)
            {
                result.Errors.Add(new ValidationErrorDto { Field = "UploadedDocumentId", Message = "Uploaded document not found" });
                result.IsValid = false;
                return Ok(result);
            }

            var supplier = await _supplierResolver.ResolveAsync(
                userId,
                data.SupplierId,
                data.SupplierSupNum,
                data.SupplierName
            );
            if (supplier == null)
            {
                result.Errors.Add(new ValidationErrorDto
                {
                    Field = "Supplier",
                    Message = data.SupplierId.HasValue
                        ? "הספק שנבחר לא נמצא או אינו שייך למשתמש זה."
                        : "לא ניתן לזהות את הספק. אנא בחר ספק מהרשימה."
                });
                result.IsValid = false;
                return Ok(result);
            }

            if (data.Items == null || data.Items.Any(i => i.CategoryId == null))
            {
                result.Errors.Add(new ValidationErrorDto
                {
                    Field = "Items",
                    Message = "Each item must have CategoryId"
                });
                result.IsValid = false;
                return Ok(result);
            }

            var categoryIds = data.Items.Select(i => i.CategoryId!.Value);


            var forbidden = await _categoryAuthorization
            .GetForbiddenCategoryIdsAsync(userId, categoryIds);

            if (forbidden.Any())
            {
                result.Errors.Add(new ValidationErrorDto
                {
                    Field = "Items",
                    Message = $"Categories not accessible: {string.Join(", ", forbidden)}"
                });
                result.IsValid = false;
                return Ok(result);
            }

            var invoice = CreateInvoiceFromExtractedData(data, doc, supplier);

            _context.Invoices.Add(invoice);

            doc.OcrStatus = OcrStatuses.Saved;

            await _context.SaveChangesAsync();

            result.IsValid = true;
            result.InvoiceId = invoice.Id;

            return Ok(result);
        }
        [HttpGet("draft/{documentId}")]
        public async Task<ActionResult<ExtractedData>> GetDraft(int documentId)
        {
            var userId = User.GetUserId();
            var doc = await _context.UploadedDocuments
                .FirstOrDefaultAsync(d => d.Id == documentId && d.UserId == userId);

            if (doc == null)
                return NotFound("Uploaded document not found");

            if (string.IsNullOrWhiteSpace(doc.ExtractedJson))
                return BadRequest("No extracted draft found for this document");

            ExtractedData? extracted;
            try
            {
                extracted = JsonSerializer.Deserialize<ExtractedData>(doc.ExtractedJson);
            }
            catch (JsonException)
            {
                return BadRequest("Draft data is corrupted");
            }

            if (extracted == null)
                return BadRequest("Draft data is invalid");

            return Ok(extracted);
        }
        private static ValidationResult ValidateExtractedDataInput(ExtractedData data)
        {
            var result = new ValidationResult
            {
                IsValid = true
            };

            if (data.UploadedDocumentId <= 0)
                result.Errors.Add(new ValidationErrorDto
                {
                    Field = "UploadedDocumentId",
                    Message = "UploadedDocumentId is required"
                });

            if (data.InvoiceDate == null)
                result.Errors.Add(new ValidationErrorDto
                {
                    Field = "InvoiceDate",
                    Message = "Invoice date is required"
                });

            if (string.IsNullOrWhiteSpace(data.InvoiceNumber))
                result.Errors.Add(new ValidationErrorDto
                {
                    Field = "InvoiceNumber",
                    Message = "Invoice number is required"
                });
            else if (!System.Text.RegularExpressions.Regex.IsMatch(data.InvoiceNumber.Trim(), @"^\d+$"))
                result.Errors.Add(new ValidationErrorDto
                {
                    Field = "InvoiceNumber",
                    Message = "Invoice number must contain digits only"
                });

            if (data.Items == null || data.Items.Count == 0)
                result.Errors.Add(new ValidationErrorDto
                {
                    Field = "Items",
                    Message = "At least one item is required"
                });

            result.IsValid = !result.Errors.Any();
            return result;
        }
        private static Invoice CreateInvoiceFromExtractedData(
            ExtractedData data,
            UploadedDocument doc,
            Supplier supplier)
        {
            var invoice = new Invoice
            {
                SupplierId = supplier.Id,
                UserId = doc.UserId ?? string.Empty,
                InvoiceNumber = data.InvoiceNumber!.Trim(),
                InvoiceDate = data.InvoiceDate ?? DateOnly.FromDateTime(DateTime.Now),
                FilePath = doc.FilePath
            };
            if (data.Items != null)
                foreach (var item in data.Items)
                {
                    var invoiceItem = new InvoiceItem
                    {
                        Name = item.Name,
                        Price = item.Price,
                        Quantity = item.Quantity,
                        CategoryId = item.CategoryId!.Value
                    };
                    invoice.Items.Add(invoiceItem);
                }

            invoice.ReCalculateTotal();
            return invoice;

        }
    }

}

