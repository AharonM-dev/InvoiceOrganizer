using API.Data;
using API.DTOs.Ocr;
using API.Services.Documents;
using Microsoft.EntityFrameworkCore;

namespace API.Services.Extraction;

/// <summary>
/// The duplicate check (D-30, A1): an invoice whose supplier and number match one of the user's saved invoices gets a
/// non-blocking <see cref="CheckCodes.DuplicateInvoice"/>, pointing at that invoice. It reads the database, so it is
/// not part of the pure <see cref="ExtractedDataValidator.Check"/> or its client mirror: the waiting list adds it on
/// read (<see cref="FindAllAsync"/>, one query for the whole list), and the invoice screen asks for it
/// (<c>GET api/invoices/duplicate</c>, <see cref="FindAsync"/>) as the user edits.
/// </summary>
/// <remarks>
/// Matched by supplier id, since a ח.פ. is unique per user (<c>SuppliersController</c>), and by the invoice number,
/// trimmed and otherwise as stored: no case folding, since invoice numbers are mostly digits. A blank number, or no
/// supplier from the list (a new one has no invoices yet), never matches.
/// </remarks>
public static class DuplicateInvoices
{
    /// <summary>The number as matched: trimmed; null when blank, which never matches.</summary>
    public static string? Key(string? invoiceNumber) =>
        string.IsNullOrWhiteSpace(invoiceNumber) ? null : invoiceNumber.Trim();

    /// <summary>The id of the user's saved invoice with this supplier and number, other than <paramref name="excludeId"/>; else null.</summary>
    public static async Task<int?> FindAsync(AppDbContext db, string userId, int? supplierId, string? invoiceNumber,
        int? excludeId = null, CancellationToken ct = default)
    {
        var number = Key(invoiceNumber);
        if (supplierId is null || number is null)
            return null;

        return await db.Invoices.AsNoTracking()
            .Where(i => i.UserId == userId && i.SupplierId == supplierId && i.InvoiceNumber.Trim() == number &&
                        (excludeId == null || i.Id != excludeId))
            .OrderBy(i => i.Id)
            .Select(i => (int?)i.Id)
            .FirstOrDefaultAsync(ct);
    }

    /// <summary>
    /// For several drafts at once (the waiting list): the saved invoice each repeats, by its (supplier id, number), in
    /// one query. Pairs with no supplier or a blank number are left out of the result.
    /// </summary>
    public static async Task<IReadOnlyDictionary<(int SupplierId, string Number), int>> FindAllAsync(AppDbContext db,
        string userId, IEnumerable<(int? SupplierId, string? InvoiceNumber)> drafts, CancellationToken ct = default)
    {
        var wanted = drafts
            .Select(d => (d.SupplierId, Number: Key(d.InvoiceNumber)))
            .Where(d => d.SupplierId is not null && d.Number is not null)
            .Select(d => (SupplierId: d.SupplierId!.Value, Number: d.Number!))
            .ToHashSet();
        if (wanted.Count == 0)
            return new Dictionary<(int, string), int>();

        var supplierIds = wanted.Select(w => w.SupplierId).Distinct().ToList();
        var numbers = wanted.Select(w => w.Number).Distinct().ToList();
        var saved = await db.Invoices.AsNoTracking()
            .Where(i => i.UserId == userId && supplierIds.Contains(i.SupplierId) && numbers.Contains(i.InvoiceNumber.Trim()))
            .OrderBy(i => i.Id)
            .Select(i => new { i.Id, i.SupplierId, i.InvoiceNumber })
            .ToListAsync(ct);

        var found = new Dictionary<(int, string), int>();
        foreach (var invoice in saved)
        {
            var key = (invoice.SupplierId, invoice.InvoiceNumber.Trim());
            if (wanted.Contains(key))
                found.TryAdd(key, invoice.Id);
        }
        return found;
    }

    /// <summary>The check for a found duplicate, to append after the pure checks; null for none.</summary>
    public static ExtractionCheck? CheckFor(int? invoiceId) =>
        invoiceId is { } id ? new ExtractionCheck { Code = CheckCodes.DuplicateInvoice, InvoiceId = id } : null;
}
