using API.Data;
using API.Entities;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace API.Tests.Integration;

/// <summary>
/// The InvoiceModelAndCrud migration must carry existing rows over without losing data:
/// rows are written with raw SQL against the previous schema, then the database is migrated.
/// </summary>
public sealed class InvoiceModelMigrationTests : IDisposable
{
    private const string PreviousMigration = "20261207145511_HashPasswordsAndUniqueEmail";
    private const string MigrationUnderTest = "20261209120033_InvoiceModelAndCrud"; // the rollback test stops here
    private const string UserId = "user-1";

    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly AppDbContext _db;

    public InvoiceModelMigrationTests()
    {
        _connection.Open();
        _db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_connection).Options);
        _db.GetService<IMigrator>().Migrate(PreviousMigration);
        SeedPreviousSchema();
    }

    [Fact]
    public async Task Existing_rows_are_carried_over()
    {
        // Up to the latest migration: the rows are read through the current model.
        await _db.Database.MigrateAsync();

        var suppliers = await _db.Suppliers.AsNoTracking().OrderBy(s => s.Id).ToListAsync();
        Assert.Equal(["012345678", "999999998", null], suppliers.Select(s => s.TaxId));
        Assert.All(suppliers, s => Assert.Null(s.DealerType));
        Assert.Equal("Leading Zero Ltd", suppliers[0].Name);
        Assert.Equal("billing@example.test", suppliers[0].ContactEmail);

        var invoices = await _db.Invoices.AsNoTracking().Include(i => i.Items).OrderBy(i => i.Id).ToListAsync();
        Assert.Equal(2, invoices.Count);

        var fromUpload = invoices[0];
        Assert.Equal("2026-0457", fromUpload.InvoiceNumber);
        Assert.Equal(new DateOnly(2026, 11, 3), fromUpload.InvoiceDate);
        Assert.Equal(1337.50m, fromUpload.ItemsTotal); // the old Total, untouched
        Assert.Equal(1337.50m, fromUpload.Total);       // not known for old rows: filled by BackfillInvoiceTotal
        Assert.Null(fromUpload.Subtotal);
        Assert.Null(fromUpload.VatAmount);
        Assert.Equal(InvoiceStatus.Approved, fromUpload.Status);
        Assert.Equal("ILS", fromUpload.Currency);
        Assert.False(fromUpload.IsPaid);
        Assert.Null(fromUpload.DocumentType);
        Assert.Equal("uploads/user-1/a.png", fromUpload.FilePath);
        Assert.Equal(7, fromUpload.UploadedDocumentId);

        var item = Assert.Single(fromUpload.Items);
        Assert.Equal(("Widget", 445.83m, 3m, (int?)1), (item.Name, item.Price, item.Quantity, item.CategoryId));

        // Saved before uploaded documents were tracked: keeps its path, has no document to link.
        var legacy = invoices[1];
        Assert.Equal("uploads/user-1/legacy.pdf", legacy.FilePath);
        Assert.Null(legacy.UploadedDocumentId);
        Assert.Equal(2, legacy.Items.Count);
        Assert.Equal(100m, legacy.ItemsTotal);
    }

    [Fact]
    public async Task Rolling_back_restores_the_previous_columns()
    {
        await _db.GetService<IMigrator>().MigrateAsync(MigrationUnderTest);
        await _db.GetService<IMigrator>().MigrateAsync(PreviousMigration);

        var supNums = await Scalars<long>("SELECT \"SupNum\" FROM \"Suppliers\" ORDER BY \"Id\"");
        Assert.Equal([12345678L, 999999998L, 0L], supNums);

        var totals = await Scalars<string>("SELECT \"Total\" FROM \"Invoices\" ORDER BY \"Id\"");
        Assert.Equal(1337.50m, decimal.Parse(totals[0], System.Globalization.CultureInfo.InvariantCulture));
    }

    private void SeedPreviousSchema()
    {
        Execute("""
            INSERT INTO "Users" ("Id", "Username", "Email", "PasswordHash", "IsAdmin", "MonthlyBudget")
            VALUES ('user-1', 'old', 'old@example.test', '', 0, '3000.0');

            INSERT INTO "Categories" ("Id", "Name", "UserId") VALUES (1, 'Office', 'user-1');

            INSERT INTO "Suppliers" ("Id", "Name", "SupNum", "ContactEmail", "PhoneNumber", "Address", "UserId") VALUES
                (1, 'Leading Zero Ltd', 12345678, 'billing@example.test', NULL, NULL, 'user-1'),
                (2, 'Nine Digits Ltd', 999999998, NULL, NULL, NULL, 'user-1'),
                (3, 'Unknown Ltd', 0, NULL, NULL, NULL, 'user-1');

            INSERT INTO "UploadedDocuments" ("Id", "FilePath", "UploadedAt", "UserId", "OcrStatus", "ExtractedJson", "ProcessedAt", "ProcessingError")
            VALUES (7, 'uploads/user-1/a.png', '2026-11-03 10:00:00', 'user-1', 'Saved', NULL, NULL, NULL);

            INSERT INTO "Invoices" ("Id", "InvoiceNumber", "InvoiceDate", "FilePath", "SupplierId", "UserId", "Total") VALUES
                (1, '2026-0457', '2026-11-03', 'uploads/user-1/a.png', 1, 'user-1', '1337.50'),
                (2, 'OLD-1', '2025-10-01', 'uploads/user-1/legacy.pdf', 2, 'user-1', '100.0');

            INSERT INTO "InvoiceItems" ("Id", "Name", "Price", "Quantity", "CategoryId", "InvoiceId") VALUES
                (1, 'Widget', '445.83', 3, 1, 1),
                (2, 'Old line A', '40.0', 1, 1, 2),
                (3, 'Old line B', '30.0', 2, 1, 2);
            """);
    }

    private void Execute(string sql)
    {
        using var command = _connection.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    private async Task<List<T>> Scalars<T>(string sql)
    {
        await using var command = _connection.CreateCommand();
        command.CommandText = sql;
        await using var reader = await command.ExecuteReaderAsync();
        var values = new List<T>();
        while (await reader.ReadAsync())
            values.Add(reader.GetFieldValue<T>(0));
        return values;
    }

    public void Dispose()
    {
        _db.Dispose();
        _connection.Dispose();
    }
}
