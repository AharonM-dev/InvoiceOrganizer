using API.Data;
using API.Entities;
using Microsoft.EntityFrameworkCore;

namespace API.Services;

public class SupplierResolver
{
    private readonly AppDbContext db;

    public SupplierResolver(AppDbContext db)
    {
        this.db = db;
    }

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
            return await db.Suppliers.FirstOrDefaultAsync(s =>
                s.Name == supplierName &&
                s.UserId == userId);
        }

        return null;
    }
}