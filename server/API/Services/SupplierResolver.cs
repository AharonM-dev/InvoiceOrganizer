using API.Data;
using API.Entities;
using Microsoft.EntityFrameworkCore;

namespace API.Services;

/// <summary>
/// Finds which of the user's existing suppliers an invoice belongs to. It never creates one:
/// an unknown supplier is created by the user (pre-filled from the draft) on the review screen.
/// </summary>
public class SupplierResolver
{
    private readonly AppDbContext db;

    public SupplierResolver(AppDbContext db)
    {
        this.db = db;
    }

    /// <summary>
    /// An explicit <paramref name="supplierId"/> wins (and must belong to the user);
    /// otherwise the supplier is matched by tax id, then by name.
    /// </summary>
    public async Task<Supplier?> ResolveAsync(
        string userId,
        int? supplierId,
        string? supplierTaxId,
        string? supplierName)
    {
        if (supplierId.HasValue)
        {
            return await db.Suppliers.FirstOrDefaultAsync(s =>
                s.Id == supplierId.Value &&
                s.UserId == userId);
        }

        return await FindExistingAsync(userId, supplierTaxId, supplierName);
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
}
