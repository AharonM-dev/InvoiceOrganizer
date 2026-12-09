using System.Linq.Expressions;
using API.Data;
using API.DTOs;
using API.Entities;
using API.Extensions;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;

namespace API.Controllers;

[Authorize]
[ApiController]
[Route("api/[controller]")]
public class SuppliersController(AppDbContext db, CategoryAuthorization categoryAuthorization) : ControllerBase
{
    private static readonly Expression<Func<Supplier, SupplierDto>> ToDtoExpr = s => new SupplierDto
    {
        Id = s.Id,
        Name = s.Name,
        TaxId = s.TaxId,
        DealerType = s.DealerType,
        DefaultCategoryId = s.DefaultCategoryId,
        ContactEmail = s.ContactEmail,
        PhoneNumber = s.PhoneNumber,
        Address = s.Address
    };

    private static readonly Func<Supplier, SupplierDto> ToDto = ToDtoExpr.Compile();

    [HttpGet]
    public async Task<ActionResult<IEnumerable<SupplierDto>>> Get()
    {
        var userId = User.GetUserId();
        return await db.Suppliers.AsNoTracking()
            .Where(s => s.UserId == userId)
            .OrderBy(s => s.Name)
            .Select(ToDtoExpr)
            .ToListAsync();
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<SupplierDto>> GetOne(int id)
    {
        var userId = User.GetUserId();
        var s = await db.Suppliers.AsNoTracking()
            .Where(x => x.Id == id && x.UserId == userId)
            .Select(ToDtoExpr)
            .FirstOrDefaultAsync();
        return s is null ? NotFound() : s;
    }

    [HttpPost]
    [ProducesResponseType<SupplierDto>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SupplierDto>> Create(SaveSupplierRequest req)
    {
        var userId = User.GetUserId();

        var invalid = await ValidateAsync(userId, req);
        if (invalid != null)
            return invalid;

        var taxId = TaxIds.Normalize(req.TaxId);
        var duplicate = await DuplicateTaxIdAsync(userId, taxId, exceptId: null);
        if (duplicate != null)
            return duplicate;

        var supplier = new Supplier { UserId = userId };
        Apply(supplier, req, taxId);

        db.Suppliers.Add(supplier);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(GetOne), new { id = supplier.Id }, ToDto(supplier));
    }

    [HttpPut("{id:int}")]
    [ProducesResponseType<SupplierDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SupplierDto>> Update(int id, SaveSupplierRequest req)
    {
        var userId = User.GetUserId();
        var supplier = await db.Suppliers.FirstOrDefaultAsync(s => s.Id == id && s.UserId == userId);
        if (supplier is null)
            return NotFound();

        var invalid = await ValidateAsync(userId, req);
        if (invalid != null)
            return invalid;

        var taxId = TaxIds.Normalize(req.TaxId);
        var duplicate = await DuplicateTaxIdAsync(userId, taxId, exceptId: id);
        if (duplicate != null)
            return duplicate;

        Apply(supplier, req, taxId);
        await db.SaveChangesAsync();
        return ToDto(supplier);
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var userId = User.GetUserId();
        var s = await db.Suppliers.FirstOrDefaultAsync(x => x.Id == id && x.UserId == userId);
        if (s is null) return NotFound();

        var supplierInUse = await db.Invoices
            .AnyAsync(x => x.SupplierId == id && x.UserId == userId);

        if (supplierInUse) return Conflict("Cannot delete supplier because it is used by existing invoices.");

        db.Suppliers.Remove(s);
        await db.SaveChangesAsync();

        return NoContent();
    }

    private static void Apply(Supplier supplier, SaveSupplierRequest req, string? taxId)
    {
        supplier.Name = req.Name.Trim();
        supplier.TaxId = taxId;
        supplier.DealerType = req.DealerType;
        supplier.DefaultCategoryId = req.DefaultCategoryId;
        supplier.ContactEmail = string.IsNullOrWhiteSpace(req.ContactEmail) ? null : req.ContactEmail.Trim();
        supplier.PhoneNumber = string.IsNullOrWhiteSpace(req.PhoneNumber) ? null : req.PhoneNumber.Trim();
        supplier.Address = string.IsNullOrWhiteSpace(req.Address) ? null : req.Address.Trim();
    }

    private async Task<ActionResult?> ValidateAsync(string userId, SaveSupplierRequest req)
    {
        var errors = new ModelStateDictionary();

        if (string.IsNullOrWhiteSpace(req.Name))
            errors.AddModelError(nameof(req.Name), "יש להזין שם ספק.");

        if (!TaxIds.IsBlankOrValid(req.TaxId))
            errors.AddModelError(nameof(req.TaxId), "ח.פ / ע.מ חייב להכיל עד 9 ספרות.");

        if (req.DefaultCategoryId is { } categoryId &&
            (await categoryAuthorization.GetForbiddenCategoryIdsAsync(userId, [categoryId])).Count > 0)
            errors.AddModelError(nameof(req.DefaultCategoryId), "הקטגוריה שנבחרה לא נמצאה.");

        return errors.ErrorCount > 0 ? ValidationProblem(errors) : null;
    }

    /// <summary>
    /// One supplier per tax id per user. Checked here rather than by a unique index, because existing
    /// data may already hold duplicates. The 409 carries the existing supplier, so the review screen can select it.
    /// </summary>
    private async Task<ActionResult?> DuplicateTaxIdAsync(string userId, string? taxId, int? exceptId)
    {
        if (taxId == null)
            return null;

        var existing = await db.Suppliers.AsNoTracking()
            .Where(s => s.UserId == userId && s.TaxId == taxId && s.Id != exceptId)
            .Select(ToDtoExpr)
            .FirstOrDefaultAsync();
        if (existing == null)
            return null;

        var problem = ProblemDetailsFactory.CreateProblemDetails(
            HttpContext,
            statusCode: StatusCodes.Status409Conflict,
            title: "Supplier already exists",
            detail: $"ספק עם ח.פ זה כבר קיים ברשימה: {existing.Name}.");
        problem.Extensions["existingSupplier"] = existing;
        return new ObjectResult(problem) { StatusCode = StatusCodes.Status409Conflict };
    }
}
