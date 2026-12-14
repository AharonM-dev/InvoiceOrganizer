using API.Data;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace API.Tests.Integration;

/// <summary>
/// The BackfillInvoiceTotal migration fills a missing document total from the lines, unless the
/// document's Subtotal and VAT are both known. Rows are written with raw SQL against the previous schema.
/// </summary>
public sealed class InvoiceTotalBackfillTests : IDisposable
{
    private const string PreviousMigration = "20261209120033_InvoiceModelAndCrud";

    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly AppDbContext _db;

    public InvoiceTotalBackfillTests()
    {
        _connection.Open();
        _db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_connection).Options);
        _db.GetService<IMigrator>().Migrate(PreviousMigration);
        SeedPreviousSchema();
    }

    [Fact]
    public async Task A_missing_total_is_filled_from_the_lines_and_nothing_else_changes()
    {
        await _db.Database.MigrateAsync();

        var invoices = await _db.Invoices.AsNoTracking().OrderBy(i => i.Id)
            .Select(i => new { i.Total, i.Subtotal, i.VatAmount, i.ItemsTotal })
            .ToListAsync();

        // Saved before document totals existed: Total ← lines, VAT stays unknown.
        Assert.Equal((1337.49m, (decimal?)null, (decimal?)null), (invoices[0].Total!.Value, invoices[0].Subtotal, invoices[0].VatAmount));
        // Has its own total: untouched (not the lines).
        Assert.Equal(118m, invoices[1].Total);
        // Subtotal and VAT both known: left for InvoiceAmounts.Total to sum (236), not overwritten with the lines.
        Assert.Null(invoices[2].Total);
        // Only a subtotal: the lines, the same as the summaries' fallback.
        Assert.Equal((40m, (decimal?)300m), (invoices[3].Total!.Value, invoices[3].Subtotal));
        Assert.Equal([1337.49m, 100m, 200m, 40m], invoices.Select(i => i.ItemsTotal)); // never changed
    }

    [Fact]
    public async Task Rolling_back_keeps_the_data()
    {
        await _db.Database.MigrateAsync();
        await _db.GetService<IMigrator>().MigrateAsync(PreviousMigration);

        var totals = await _db.Invoices.AsNoTracking().OrderBy(i => i.Id).Select(i => i.Total).ToListAsync();
        Assert.Equal([1337.49m, 118m, null, 40m], totals);
    }

    private void SeedPreviousSchema()
    {
        using var command = _connection.CreateCommand();
        command.CommandText = """
            INSERT INTO "Users" ("Id", "Username", "Email", "PasswordHash", "IsAdmin", "MonthlyBudget")
            VALUES ('user-1', 'old', 'old@example.test', '', 0, '3000.0');

            INSERT INTO "Suppliers" ("Id", "Name", "TaxId", "UserId") VALUES (1, 'Supplier Ltd', '999999998', 'user-1');

            INSERT INTO "Invoices" ("Id", "InvoiceNumber", "InvoiceDate", "SupplierId", "UserId", "Status", "Currency", "IsPaid",
                                    "ItemsTotal", "Subtotal", "VatAmount", "Total") VALUES
                (1, 'OLD-1', '2026-11-03', 1, 'user-1', 'Approved', 'ILS', 0, '1337.49', NULL, NULL, NULL),
                (2, 'NEW-1', '2026-12-01', 1, 'user-1', 'Approved', 'ILS', 0, '100.0', '100.0', '18.0', '118.0'),
                (3, 'NEW-2', '2026-12-02', 1, 'user-1', 'Approved', 'ILS', 0, '200.0', '200.0', '36.0', NULL),
                (4, 'NEW-3', '2026-12-03', 1, 'user-1', 'Approved', 'ILS', 0, '40.0', '300.0', NULL, NULL);
            """;
        command.ExecuteNonQuery();
    }

    public void Dispose()
    {
        _db.Dispose();
        _connection.Dispose();
    }
}
