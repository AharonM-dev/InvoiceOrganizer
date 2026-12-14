using API.Data;
using API.Entities;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace API.Tests.Integration;

/// <summary>
/// The AddReportingPeriods migration: existing users get monthly periods and no period records;
/// existing invoices are stamped with their upload time, else their invoice date.
/// </summary>
public sealed class ReportingPeriodsMigrationTests : IDisposable
{
    private const string PreviousMigration = "20261214162651_BackfillInvoiceTotal";

    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly AppDbContext _db;

    public ReportingPeriodsMigrationTests()
    {
        _connection.Open();
        _db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_connection).Options);
        _db.GetService<IMigrator>().Migrate(PreviousMigration);

        using var command = _connection.CreateCommand();
        command.CommandText = """
            INSERT INTO "Users" ("Id", "Username", "Email", "PasswordHash", "IsAdmin", "MonthlyBudget")
            VALUES ('user-1', 'old', 'old@example.test', '', 0, '3000.0');

            INSERT INTO "Suppliers" ("Id", "Name", "TaxId", "UserId") VALUES (1, 'Supplier Ltd', '999999998', 'user-1');

            INSERT INTO "UploadedDocuments" ("Id", "FilePath", "UploadedAt", "UserId", "OcrStatus")
            VALUES (7, 'uploads/user-1/a.png', '2026-11-05 08:30:00', 'user-1', 'Saved');

            INSERT INTO "Invoices" ("Id", "InvoiceNumber", "InvoiceDate", "SupplierId", "UserId", "Status", "Currency", "IsPaid",
                                    "ItemsTotal", "Total", "UploadedDocumentId") VALUES
                (1, 'UP-1', '2026-11-03', 1, 'user-1', 'Approved', 'ILS', 0, '100.0', '118.0', 7),
                (2, 'MAN-1', '2026-10-20', 1, 'user-1', 'Approved', 'ILS', 0, '50.0', '50.0', NULL);
            """;
        command.ExecuteNonQuery();
    }

    [Fact]
    public async Task Existing_users_are_monthly_and_existing_invoices_are_stamped()
    {
        await _db.Database.MigrateAsync();

        var user = await _db.Users.AsNoTracking().SingleAsync();
        Assert.Equal(ReportingPeriodLength.Month, user.ReportingPeriod);
        Assert.Empty(await _db.ReportingPeriods.ToListAsync());

        var stamps = await _db.Invoices.AsNoTracking().OrderBy(i => i.Id).Select(i => new { i.CreatedAt, i.UpdatedAt }).ToListAsync();
        Assert.Equal(new DateTime(2026, 11, 5, 8, 30, 0), stamps[0].CreatedAt); // its upload
        Assert.Equal(new DateTime(2026, 10, 20), stamps[1].CreatedAt);          // manual: its invoice date
        Assert.All(stamps, s => Assert.Equal(s.CreatedAt, s.UpdatedAt));
    }

    [Fact]
    public async Task Rolling_back_keeps_the_invoices()
    {
        await _db.Database.MigrateAsync();
        await _db.GetService<IMigrator>().MigrateAsync(PreviousMigration);

        await using var command = _connection.CreateCommand();
        command.CommandText = """SELECT COUNT(*) FROM "Invoices" """;
        Assert.Equal(2L, (long)(await command.ExecuteScalarAsync())!);
    }

    public void Dispose()
    {
        _db.Dispose();
        _connection.Dispose();
    }
}
