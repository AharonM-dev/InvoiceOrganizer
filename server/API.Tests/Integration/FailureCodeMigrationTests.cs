using API.Data;
using API.DTOs.Documents;
using API.Services.Extraction;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace API.Tests.Integration;

/// <summary>
/// The AddDocumentFailureCode migration: failed documents get a code from the message stored so far, once, and
/// rolling back drops the column and keeps the documents.
/// </summary>
public sealed class FailureCodeMigrationTests : IDisposable
{
    private const string PreviousMigration = "20261215125403_AddDemoAccounts";

    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly AppDbContext _db;

    public FailureCodeMigrationTests()
    {
        _connection.Open();
        _db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_connection).Options);
        _db.GetService<IMigrator>().Migrate(PreviousMigration);
    }

    // The two messages failed rows hold from before this migration (as of a11037d), frozen here on purpose: the
    // migration matches the text those rows really have, whatever the extractor says later.
    private const string UnsupportedFileMessage = "סוג הקובץ אינו נתמך בחילוץ האוטומטי. יש להעלות PDF, JPG או PNG.";
    private const string ServiceUnavailableMessage = "שירות החילוץ האוטומטי אינו זמין כרגע. נסה שוב בעוד כמה דקות.";

    private async Task AddDocumentAsync(int id, string status, string? error)
    {
        await using var command = _connection.CreateCommand();
        command.CommandText = """
            INSERT INTO "UploadedDocuments" ("Id", "FilePath", "UploadedAt", "UserId", "OcrStatus", "ProcessingError")
            VALUES ($id, 'uploads/a.png', '2026-12-01 08:00:00', NULL, $status, $error);
            """;
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$status", status);
        command.Parameters.AddWithValue("$error", (object?)error ?? DBNull.Value);
        await command.ExecuteNonQueryAsync();
    }

    private async Task SeedAsync()
    {
        await AddDocumentAsync(1, "Failed", UnsupportedFileMessage);
        await AddDocumentAsync(2, "Failed", ServiceUnavailableMessage);
        await AddDocumentAsync(3, "Failed", InvoiceExtractionException.DefaultUserMessage);
        await AddDocumentAsync(4, "Failed", "Gemini returned HTTP 500.");                // an unknown, older text
        await AddDocumentAsync(5, "Failed", null);
        await AddDocumentAsync(6, "PendingValidation", null);
        await AddDocumentAsync(7, "Pending", "סוג הקובץ אינו נתמך");                     // not failed: no code
    }

    [Fact]
    public async Task Failed_documents_get_a_code_from_their_stored_message()
    {
        await SeedAsync();

        await _db.Database.MigrateAsync();

        var codes = await _db.UploadedDocuments.AsNoTracking().OrderBy(d => d.Id).Select(d => d.FailureCode).ToListAsync();
        Assert.Equal(
            [FailureCodes.UnsupportedFile, FailureCodes.ServiceUnavailable, FailureCodes.Unreadable,
             FailureCodes.Unreadable, FailureCodes.Unreadable, null, null],
            codes);
    }

    [Fact]
    public async Task Rolling_back_drops_the_column_and_keeps_the_documents()
    {
        await SeedAsync();
        await _db.Database.MigrateAsync();

        await _db.GetService<IMigrator>().MigrateAsync(PreviousMigration);

        await using var command = _connection.CreateCommand();
        command.CommandText = """SELECT COUNT(*) FROM pragma_table_info('UploadedDocuments') WHERE name = 'FailureCode'""";
        Assert.Equal(0L, (long)(await command.ExecuteScalarAsync())!);
        command.CommandText = """SELECT COUNT(*) FROM "UploadedDocuments" """;
        Assert.Equal(7L, (long)(await command.ExecuteScalarAsync())!);
    }

    public void Dispose()
    {
        _db.Dispose();
        _connection.Dispose();
    }
}
