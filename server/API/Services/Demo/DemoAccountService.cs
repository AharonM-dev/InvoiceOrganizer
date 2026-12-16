using System.Security.Cryptography;
using System.Text.Json;
using API.Constants;
using API.Data;
using API.Entities;
using API.Services.Extraction;
using API.Services.Invoices;
using API.Services.Periods;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace API.Services.Demo;

/// <summary>
/// Creates a demo account with ready data (spec §4.6, G2-03): the default categories and the dev seed's
/// fictitious suppliers, three months of approved invoices, three documents waiting for review (one with
/// warnings), and the previous period exported and not yet sent. Everything is created in one transaction,
/// so a demo account never exists half-made. The account is deleted after <see cref="DemoOptions.Lifetime"/>
/// by <see cref="DemoCleanupService"/>.
/// </summary>
public class DemoAccountService(
    AppDbContext db,
    TimeProvider time,
    IWebHostEnvironment env,
    IOptions<DemoOptions> options,
    IOptions<AllocationNumberOptions> allocation,
    AccountDeletion deletion,
    ILogger<DemoAccountService> logger)
{
    public const string Username = "משתמש הדגמה";

    /// <summary>Approved history: this many invoices over this many months, the current month included.</summary>
    public const int InvoiceCount = 12;
    public const int HistoryMonths = 3;

    /// <summary>
    /// The waiting documents: a file in the assets folder and how long ago it was "uploaded". The draft of each
    /// is the one <see cref="FakeInvoiceExtractor"/> gives that file, so a re-read gives the same result.
    /// </summary>
    public static readonly IReadOnlyList<(string File, TimeSpan UploadedAgo)> WaitingDocuments =
    [
        ("demo-invoice-1.png", TimeSpan.FromHours(2)),
        ("demo-invoice-2.png", TimeSpan.FromHours(5)),
        ("demo-invoice-3.png", TimeSpan.FromHours(26)),
    ];

    // Stateless and thread-safe.
    private static readonly PasswordHasher<Users> PasswordHasher = new();

    public async Task<Users> CreateAsync(CancellationToken ct = default)
    {
        var now = time.GetUtcNow().UtcDateTime;
        var today = DateOnly.FromDateTime(time.GetLocalNow().DateTime);

        // Same shape as AccountController.Register: a normalized unique email, a hashed password, the default
        // categories. The email is clearly not real (.invalid is reserved) and the random password is never
        // returned: the account is reachable only through the token of this response.
        var user = new Users
        {
            Username = Username,
            Email = $"demo-{Guid.NewGuid():N}@demo.invalid",
            IsDemo = true,
            CreatedAt = now,
        };
        user.PasswordHash = PasswordHasher.HashPassword(user, Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)));

        var categories = DefaultCategories.For(user).ToList();
        var suppliers = DevSeeder.DemoSuppliers(user);
        var invoices = DevSeeder.DemoInvoices(user, suppliers, categories, today, InvoiceCount, HistoryMonths).ToList();

        var copiedFiles = new List<string>();
        try
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);

            db.Users.Add(user);
            db.Categories.AddRange(categories);
            db.Suppliers.AddRange(suppliers);
            db.Invoices.AddRange(invoices);
            await db.SaveChangesAsync(ct);

            await AddWaitingDocumentsAsync(user, now, today, copiedFiles, ct);
            await ExportPreviousPeriodAsync(user, invoices, today, ct);
            await db.SaveChangesAsync(ct);

            await tx.CommitAsync(ct);
        }
        catch
        {
            // The transaction rolled back; the copies would be orphans.
            deletion.DeleteUploadedFiles(copiedFiles);
            throw;
        }

        logger.LogInformation("Created demo account {UserId}.", user.Id);
        return user;
    }

    /// <summary>
    /// Copies each demo file into the uploads folder and adds it as a document waiting for review, with the draft
    /// already in place (as <see cref="OcrWorker"/> stores it), so the worker never picks it up.
    /// </summary>
    private async Task AddWaitingDocumentsAsync(Users user, DateTime now, DateOnly today, List<string> copiedFiles, CancellationToken ct)
    {
        var assets = options.Value.ResolveAssetsPath();
        var webRoot = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
        var documents = new List<(UploadedDocument Document, byte[] File)>();

        foreach (var (fileName, uploadedAgo) in WaitingDocuments)
        {
            var bytes = await File.ReadAllBytesAsync(Path.Combine(assets, fileName), ct);

            // Same folder and naming as UploadController.
            var relativePath = $"uploads/invoices/{Guid.NewGuid()}{Path.GetExtension(fileName)}";
            if (!UploadPaths.TryResolve(webRoot, relativePath, out var fullPath))
                throw new InvalidOperationException("The uploads folder could not be resolved.");
            Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
            copiedFiles.Add(relativePath);
            await File.WriteAllBytesAsync(fullPath, bytes, ct);

            var uploadedAt = now - uploadedAgo;
            var document = new UploadedDocument
            {
                FilePath = relativePath,
                UploadedAt = uploadedAt,
                ProcessedAt = uploadedAt,
                UserId = user.Id,
                User = user,
                OcrStatus = OcrStatuses.PendingValidation,
            };
            db.UploadedDocuments.Add(document);
            documents.Add((document, bytes));
        }

        // The draft carries its document's id, so save the documents first.
        await db.SaveChangesAsync(ct);

        foreach (var (document, bytes) in documents)
        {
            var draft = FakeInvoiceExtractor.DraftFor(FakeInvoiceExtractor.ScenarioFor(bytes), today);

            // As OcrWorker prepares a draft for review.
            draft.UploadedDocumentId = document.Id;
            draft.SupplierId = null;
            draft.Items.ForEach(i => i.CategoryId = null);
            // Before the validator, so its warnings match the stored date.
            draft.InvoiceDate = DraftDateFor(draft.InvoiceDate, today, user.ReportingPeriod);
            draft.Warnings.AddRange(ExtractedDataValidator.Validate(draft, today, allocation.Value));
            document.ExtractedJson = JsonSerializer.Serialize(draft);
        }
    }

    /// <summary>
    /// The date a waiting draft is seeded with: the Fake extractor's date, moved up to the first day of the current
    /// period when it falls before it. The previous period is seeded as exported, so a waiting document dated in it
    /// would make that period "changed since the export" once approved; the demo doesn't intend that (days 1–10 of
    /// a month, for the draft dated ten days back).
    /// </summary>
    public static DateOnly? DraftDateFor(DateOnly? extracted, DateOnly today, ReportingPeriodLength length)
    {
        var start = PeriodCalendar.For(today, length).Start;
        return extracted < start ? start : extracted;
    }

    /// <summary>How long before the current period starts the seed dates the previous period's export (B7).</summary>
    public static readonly TimeSpan ExportBeforePeriodStart = TimeSpan.FromDays(3);

    /// <summary>
    /// When the seed says the previous period was exported: a few days before the current period starts, at 10:00
    /// local time, so "הקובץ הורד ב־…" never reads as today, when the visitor exported nothing (D-30, B7). In UTC, as
    /// exports are stored.
    /// </summary>
    public static DateTime ExportedAtFor(DateOnly today, ReportingPeriodLength length, TimeZoneInfo localZone)
    {
        var day = PeriodCalendar.For(today, length).Start.ToDateTime(new TimeOnly(10, 0)) - ExportBeforePeriodStart;
        return TimeZoneInfo.ConvertTimeToUtc(day, localZone);
    }

    /// <summary>
    /// Records the previous period as exported and not sent, with the same snapshot as
    /// <c>PeriodsController.Export</c> (<see cref="PeriodExport.Snapshot"/>), dated by <see cref="ExportedAtFor"/>.
    /// Called after the invoices are saved. Saving stamps them with the current time (<c>AppDbContext</c>), which
    /// would be after that date and read as "changed since the export", so the invoices dated before the current
    /// period are stamped an hour before it.
    /// </summary>
    private async Task ExportPreviousPeriodAsync(Users user, List<Invoice> invoices, DateOnly today, CancellationToken ct)
    {
        var current = PeriodCalendar.For(today, user.ReportingPeriod);
        var span = PeriodCalendar.Previous(current, user.ReportingPeriod);
        var exportedAt = ExportedAtFor(today, user.ReportingPeriod, time.LocalTimeZone);

        var stamped = exportedAt.AddHours(-1);
        await db.Invoices
            .Where(i => i.UserId == user.Id && i.InvoiceDate < current.Start)
            .ExecuteUpdateAsync(set => set.SetProperty(i => i.CreatedAt, stamped).SetProperty(i => i.UpdatedAt, stamped), ct);

        var record = new ReportingPeriod
        {
            UserId = user.Id,
            User = user,
            Start = span.Start,
            End = span.End,
        };
        var approved = invoices
            .Where(i => i.Status == InvoiceStatus.Approved && span.Contains(i.InvoiceDate))
            .OrderBy(i => i.InvoiceDate).ThenBy(i => i.InvoiceNumber).ThenBy(i => i.Id);
        PeriodExport.Snapshot(record, approved, exportedAt);
        db.ReportingPeriods.Add(record);
    }
}
