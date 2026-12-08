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
        int? supplierSupNum,
        string? supplierName)
    {
        if (supplierId.HasValue)
        {
            return await db.Suppliers.FirstOrDefaultAsync(s =>
                s.Id == supplierId.Value &&
                s.UserId == userId);
        }

        return await FindExistingAsync(userId, supplierSupNum, supplierName);
    }

    /// <summary>Matches an existing supplier of the user by tax id first, then by (trimmed) name.</summary>
    public async Task<Supplier?> FindExistingAsync(string userId, int? supplierSupNum, string? supplierName)
    {
        if (supplierSupNum.HasValue)
        {
            var supplier = await db.Suppliers.FirstOrDefaultAsync(s =>
                s.SupNum == supplierSupNum.Value &&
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

    /// <summary>Supplier.SupNum is numeric; the extracted tax id is a digit string (dashes allowed).</summary>
    public static int? ParseSupNum(string? taxId)
    {
        if (string.IsNullOrWhiteSpace(taxId)) return null;
        var digits = new string(taxId.Where(char.IsAsciiDigit).ToArray());
        return int.TryParse(digits, out var value) ? value : null;
    }
}
