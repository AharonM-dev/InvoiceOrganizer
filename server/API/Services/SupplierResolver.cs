using API.Data;
using API.Entities;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;

namespace API.Services;

/// <summary>
/// Finds which of the user's suppliers an invoice belongs to and, on approval, creates the supplier
/// from the extracted details when the user has none that matches (spec §5.3, Q-09).
/// </summary>
public class SupplierResolver
{
    /// <summary>The explicit supplier id is not one of the user's suppliers.</summary>
    public const string NotFoundCode = "supplier_not_found";

    /// <summary>No supplier was chosen, none matched, and there is no extracted name to create one from.</summary>
    public const string NameMissingCode = "supplier_name_missing";

    private readonly AppDbContext db;

    public SupplierResolver(AppDbContext db)
    {
        this.db = db;
    }

    /// <summary>
    /// An explicit <paramref name="supplierId"/> wins (and must belong to the user). Otherwise the supplier
    /// is matched by tax id, then by name, and created from those details when nothing matches.
    /// </summary>
    /// <remarks>
    /// A created supplier is only added to the context: it is inserted by the caller's
    /// <c>SaveChangesAsync</c>, in the same transaction as the invoice. Its category starts empty.
    /// </remarks>
    public async Task<SupplierResolution> ResolveOrCreateAsync(
        string userId,
        int? supplierId,
        string? supplierTaxId,
        string? supplierName)
    {
        if (supplierId.HasValue)
        {
            var chosen = await db.Suppliers.FirstOrDefaultAsync(s =>
                s.Id == supplierId.Value &&
                s.UserId == userId);

            // An invalid or foreign id is an error, never a silent fall back to matching.
            return chosen == null ? SupplierResolution.Failed(NotFoundCode) : SupplierResolution.Found(chosen);
        }

        var existing = await FindExistingAsync(userId, supplierTaxId, supplierName);
        if (existing != null)
            return SupplierResolution.Found(existing);

        if (string.IsNullOrWhiteSpace(supplierName))
            return SupplierResolution.Failed(NameMissingCode);

        var created = new Supplier
        {
            Name = supplierName.Trim(),
            TaxId = TaxIds.Normalize(supplierTaxId),
            UserId = userId,
        };
        db.Suppliers.Add(created);
        return SupplierResolution.Found(created);
    }

    /// <summary>Matches an existing supplier of the user by tax id first, then by (trimmed) name.</summary>
    /// <remarks>The tax id is normalized first (digits only, padded to 9), the same way it is stored.</remarks>
    public async Task<Supplier?> FindExistingAsync(string userId, string? supplierTaxId, string? supplierName)
    {
        var taxId = TaxIds.Normalize(supplierTaxId);
        if (taxId != null)
        {
            var supplier = await db.Suppliers.FirstOrDefaultAsync(s =>
                s.TaxId == taxId &&
                s.UserId == userId);

            if (supplier != null)
                return supplier;
        }

        if (!string.IsNullOrWhiteSpace(supplierName))
        {
            var name = supplierName.Trim();
            return await db.Suppliers.FirstOrDefaultAsync(s =>
                s.Name.Trim() == name &&
                s.UserId == userId);
        }

        return null;
    }

    /// <summary>
    /// Stores the first category the user saves with a supplier as its default.
    /// A default that is already set is kept: later choices don't overwrite it.
    /// </summary>
    public static void RememberFirstCategory(Supplier supplier, int? categoryId)
    {
        if (supplier.DefaultCategoryId == null && categoryId.HasValue)
            supplier.DefaultCategoryId = categoryId;
    }
}

/// <summary>The outcome of <see cref="SupplierResolver.ResolveOrCreateAsync"/>: a supplier, or an error code.</summary>
public sealed record SupplierResolution(Supplier? Supplier, string? ErrorCode)
{
    public static SupplierResolution Found(Supplier supplier) => new(supplier, null);
    public static SupplierResolution Failed(string errorCode) => new(null, errorCode);
}

/// <summary>The one 400 for a supplier that can't be resolved, shared by every way of saving an invoice.</summary>
public static class SupplierProblemExtensions
{
    /// <summary>
    /// Adds the supplier error to <paramref name="errors"/> (with any other field errors already there) and returns
    /// them as a 400 with a <c>code</c> (<see cref="SupplierResolver.NotFoundCode"/> or
    /// <see cref="SupplierResolver.NameMissingCode"/>) the client can word itself (Q-10), next to today's Hebrew text.
    /// </summary>
    public static ActionResult SupplierProblem(this ControllerBase controller, ModelStateDictionary errors, string code)
    {
        errors.AddModelError("Supplier", code == SupplierResolver.NotFoundCode
            ? "הספק שנבחר לא נמצא או אינו שייך למשתמש זה."
            : "לא זוהה שם ספק במסמך. בחר ספק מהרשימה או צור ספק חדש.");

        var problem = controller.ProblemDetailsFactory.CreateValidationProblemDetails(controller.HttpContext, errors);
        problem.Extensions["code"] = code;
        return controller.ValidationProblem(problem);
    }
}
