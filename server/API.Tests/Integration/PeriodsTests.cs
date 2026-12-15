using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using API.Constants;
using API.DTOs;
using API.DTOs.Ocr;
using API.DTOs.Periods;
using API.Entities;
using API.Services.Periods;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary>Reporting periods (spec §5.2): states, export, sent, changes since the export, two-month periods.</summary>
public class PeriodsTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    // A past month, so it is over whatever day the tests run.
    private static readonly DateOnly March = new(2025, 3, 1);

    private static DateOnly Today => DateOnly.FromDateTime(DateTime.Now);

    private async Task<(TestUser User, int SupplierId, int CategoryId)> NewUserAsync(string name = "periods")
    {
        var user = await factory.RegisterUserAsync(name);
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        return (user, supplierId, categoryId);
    }

    private static SaveInvoiceRequest Invoice(int supplierId, int categoryId, DateOnly date,
        decimal subtotal = 100m, decimal? vat = 18m, decimal? total = 118m, string number = "INV-1") => new()
    {
        SupplierId = supplierId,
        InvoiceNumber = number,
        InvoiceDate = date,
        DocumentType = DocumentType.TaxInvoice,
        CategoryId = categoryId,
        Subtotal = subtotal,
        VatAmount = vat,
        Total = total,
        AllocationNumber = "123456789",
        Items = [new() { Name = "Line", UnitPrice = subtotal, Quantity = 1m }],
    };

    private static Task<PeriodDto?> GetPeriodAsync(TestUser user, DateOnly start) =>
        user.Client.GetFromJsonAsync<PeriodDto>($"/api/periods/{start:yyyy-MM-dd}");

    private static async Task<PeriodExportDto> ExportAsync(TestUser user, DateOnly start)
    {
        var response = await user.Client.PostAsync($"/api/periods/{start:yyyy-MM-dd}/export", null);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<PeriodExportDto>())!;
    }

    private static Task<HttpResponseMessage> MarkSentAsync(TestUser user, DateOnly start, DateOnly? sentAt = null) =>
        user.Client.PutAsJsonAsync($"/api/periods/{start:yyyy-MM-dd}/sent", new MarkPeriodSentRequest { SentAt = sentAt });

    /// <summary>A document waiting for review: with a draft date, or none (then its upload date decides).</summary>
    private Task AddPendingDocumentAsync(TestUser user, DateOnly? draftDate, DateTime uploadedAtUtc, string status = OcrStatuses.PendingValidation) =>
        factory.WithDbAsync(async db =>
        {
            db.UploadedDocuments.Add(new UploadedDocument
            {
                UserId = user.Id,
                FilePath = $"uploads/{user.Id}/{Guid.NewGuid():N}.png",
                UploadedAt = uploadedAtUtc,
                OcrStatus = status,
                ExtractedJson = draftDate is null ? null : JsonSerializer.Serialize(new ExtractedData { InvoiceDate = draftDate }),
            });
            await db.SaveChangesAsync();
        });

    [Fact]
    public async Task An_ended_period_moves_from_ready_to_awaiting_send_to_sent_and_back()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(4)));

        var ready = (await GetPeriodAsync(user, March))!;
        Assert.Equal((PeriodState.Ready, March.AddMonths(1).AddDays(-1), 1, 0), (ready.State, ready.End, ready.InvoiceCount, ready.PendingCount));
        Assert.Null(ready.ExportedAt);

        var export = await ExportAsync(user, March);
        Assert.Equal(PeriodState.AwaitingSend, export.Period.State);
        Assert.NotNull(export.Period.ExportedAt);
        Assert.Equal(0, export.PendingLeftOut);
        Assert.False(export.Period.Changed);

        // Sent on an earlier, edited day; a future day is refused.
        Assert.Equal(HttpStatusCode.BadRequest, (await MarkSentAsync(user, March, Today.AddDays(1))).StatusCode);
        var sentResponse = await MarkSentAsync(user, March, Today.AddDays(-1));
        sentResponse.EnsureSuccessStatusCode();
        var sent = (await sentResponse.Content.ReadFromJsonAsync<PeriodDto>())!;
        Assert.Equal((PeriodState.Sent, (DateOnly?)Today.AddDays(-1)), (sent.State, sent.SentAt));

        // Undo: back to awaiting sending.
        var unmarked = (await (await user.Client.DeleteAsync($"/api/periods/{March:yyyy-MM-dd}/sent")).Content.ReadFromJsonAsync<PeriodDto>())!;
        Assert.Equal((PeriodState.AwaitingSend, (DateOnly?)null), (unmarked.State, unmarked.SentAt));
        Assert.Equal(HttpStatusCode.Conflict, (await user.Client.DeleteAsync($"/api/periods/{March:yyyy-MM-dd}/sent")).StatusCode);

        // Sent with the default date (today), then exported again: awaiting sending, the sending kept as a note.
        (await MarkSentAsync(user, March)).EnsureSuccessStatusCode();
        var again = await ExportAsync(user, March);
        Assert.Equal((PeriodState.AwaitingSend, (DateOnly?)null, (DateOnly?)Today), (again.Period.State, again.Period.SentAt, again.Period.PreviousSentAt));
    }

    [Fact]
    public async Task A_period_is_open_until_it_ends_and_while_something_waits_for_review()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var current = PeriodCalendar.For(Today, ReportingPeriodLength.Month);
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, current.Start));
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));
        await AddPendingDocumentAsync(user, draftDate: March.AddDays(9), uploadedAtUtc: DateTime.UtcNow);

        var periods = (await user.Client.GetFromJsonAsync<List<PeriodDto>>("/api/periods"))!;
        var now = periods.Single(p => p.Start == current.Start);
        Assert.Equal((PeriodState.Open, 1, 0), (now.State, now.InvoiceCount, now.PendingCount));

        // March is over, but a document dated in March still waits.
        var march = periods.Single(p => p.Start == March);
        Assert.Equal((PeriodState.Open, 1, 1), (march.State, march.InvoiceCount, march.PendingCount));

        // Newest first, every month in between listed (empty ones have no invoices).
        Assert.Equal(current.Start, periods[0].Start);
        Assert.Equal(March, periods[^1].Start);
        Assert.Equal(PeriodState.NoInvoices, periods.Single(p => p.Start == March.AddMonths(1)).State);
    }

    [Fact]
    public async Task Exporting_an_open_period_leaves_out_what_waits_and_says_so()
    {
        // G4-01 (a): "ייצוא בכל זאת" from an open period.
        var (user, supplierId, categoryId) = await NewUserAsync();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(1), number: "A-1"));
        var pendingInvoice = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(2), number: "P-1"));
        await factory.WithDbAsync(db => db.Invoices.Where(i => i.Id == pendingInvoice)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Status, InvoiceStatus.PendingReview)));
        await AddPendingDocumentAsync(user, draftDate: March.AddDays(3), uploadedAtUtc: DateTime.UtcNow);

        Assert.Equal(PeriodState.Open, (await GetPeriodAsync(user, March))!.State);
        var export = await ExportAsync(user, March);

        Assert.Equal(PeriodState.AwaitingSend, export.Period.State);
        Assert.Equal(2, export.PendingLeftOut); // the pending invoice and the pending document
        Assert.Equal(["A-1"], export.Rows.Select(r => r.InvoiceNumber));
    }

    [Fact]
    public async Task An_ended_period_with_nothing_captured_has_no_invoices_and_no_export()
    {
        // G4-01 (b).
        var (user, supplierId, categoryId) = await NewUserAsync();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddMonths(1)));

        var empty = (await GetPeriodAsync(user, March))!;
        Assert.Equal((PeriodState.NoInvoices, 0), (empty.State, empty.InvoiceCount));

        var export = await user.Client.PostAsync($"/api/periods/{March:yyyy-MM-dd}/export", null);
        Assert.Equal(HttpStatusCode.Conflict, export.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await MarkSentAsync(user, March)).StatusCode); // not exported

        // A future period cannot be exported either.
        var next = PeriodCalendar.For(Today, ReportingPeriodLength.Month).End.AddDays(1);
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Client.PostAsync($"/api/periods/{next:yyyy-MM-dd}/export", null)).StatusCode);
    }

    [Fact]
    public async Task Export_rows_are_the_approved_invoices_with_the_nine_columns()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(5), number: "B-2"));
        // No VAT and no subtotal: VAT 0, pre-VAT = total.
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(1), subtotal: 50m, vat: null, total: 50m, number: "B-1"));
        var pending = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(2), number: "PENDING"));
        await factory.WithDbAsync(db => db.Invoices.Where(i => i.Id == pending)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Status, InvoiceStatus.PendingReview)));

        var rows = (await ExportAsync(user, March)).Rows;

        Assert.Equal(["B-1", "B-2"], rows.Select(r => r.InvoiceNumber)); // by date; the pending one is left out
        var row = rows[1];
        Assert.Equal(("Test Supplier", "123456782", March.AddDays(5), (DocumentType?)DocumentType.TaxInvoice, "123456789"),
            (row.SupplierName, row.SupplierTaxId, row.InvoiceDate, row.DocumentType, row.AllocationNumber));
        Assert.Equal((100m, 18m, 118m), (row.PreVat, row.Vat, row.Total));
        Assert.Equal((50m, 0m, 50m), (rows[0].PreVat, rows[0].Vat, rows[0].Total));
    }

    [Fact]
    public async Task Adding_fixing_or_deleting_an_invoice_after_the_export_marks_the_period_as_changed()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var kept = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(1), number: "KEPT"));
        var toFix = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(2), number: "FIX"));
        var toDelete = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(3), 200m, 36m, 236m, "DEL"));
        await ExportAsync(user, March);
        (await MarkSentAsync(user, March)).EnsureSuccessStatusCode();
        Assert.False((await GetPeriodAsync(user, March))!.Changed);

        // Fix: the VAT was wrong (18 → 17). Delete one. Add one.
        (await user.Client.PutAsJsonAsync($"/api/invoices/{toFix}", Invoice(supplierId, categoryId, March.AddDays(2), 100m, 17m, 117m, "FIX")))
            .EnsureSuccessStatusCode();
        (await user.Client.DeleteAsync($"/api/invoices/{toDelete}")).EnsureSuccessStatusCode();
        var added = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March.AddDays(4), 10m, 1.8m, 11.8m, "NEW"));

        var period = (await GetPeriodAsync(user, March))!;
        Assert.Equal(PeriodState.Sent, period.State); // still sent, with the flag
        Assert.True(period.Changed);
        Assert.Equal(
            [(PeriodChangeKind.Fixed, toFix), (PeriodChangeKind.Added, added), (PeriodChangeKind.Deleted, toDelete)],
            period.Changes.Select(c => (c.Kind, c.InvoiceId)));
        Assert.DoesNotContain(period.Changes, c => c.InvoiceId == kept);
        Assert.Equal(-1m + 1.8m - 36m, period.VatDifference);
        var deleted = period.Changes.Single(c => c.Kind == PeriodChangeKind.Deleted);
        Assert.Equal(((decimal?)236m, (decimal?)36m, (decimal?)null), (deleted.TotalBefore, deleted.VatBefore, deleted.TotalAfter));

        // "ייצוא מעודכן": back to awaiting sending, nothing changed since, the sending kept as a note.
        var updated = await ExportAsync(user, March);
        Assert.Equal((PeriodState.AwaitingSend, false, (DateOnly?)Today), (updated.Period.State, updated.Period.Changed, updated.Period.PreviousSentAt));
    }

    [Fact]
    public async Task Editing_only_a_line_counts_as_a_fix()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var id = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));
        await ExportAsync(user, March);

        var edit = Invoice(supplierId, categoryId, March);
        edit.Items[0].Name = "Renamed line"; // same amounts, same header
        (await user.Client.PutAsJsonAsync($"/api/invoices/{id}", edit)).EnsureSuccessStatusCode();

        var change = Assert.Single((await GetPeriodAsync(user, March))!.Changes);
        Assert.Equal((PeriodChangeKind.Fixed, 0m), (change.Kind, change.VatDifference));
    }

    [Fact]
    public async Task A_save_with_no_changes_is_not_a_fix()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var id = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));
        await ExportAsync(user, March);

        // Saving replaces the lines; putting back the same ones must not count as a change.
        (await user.Client.PutAsJsonAsync($"/api/invoices/{id}", Invoice(supplierId, categoryId, March))).EnsureSuccessStatusCode();

        var period = (await GetPeriodAsync(user, March))!;
        Assert.False(period.Changed);
        Assert.Empty(period.Changes);
    }

    [Fact]
    public async Task An_exported_period_stays_listed_after_its_invoices_are_deleted()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var id = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));
        await ExportAsync(user, March);
        (await user.Client.DeleteAsync($"/api/invoices/{id}")).EnsureSuccessStatusCode();

        var list = (await user.Client.GetFromJsonAsync<List<PeriodDto>>("/api/periods"))!;
        var march = Assert.Single(list, p => p.Start == March);
        Assert.True(march.Changed);
        Assert.Equal(PeriodChangeKind.Deleted, Assert.Single(march.Changes).Kind);
    }

    [Fact]
    public async Task The_list_ignores_dates_before_the_year_2000()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, new DateOnly(1, 1, 1), number: "YEAR-1"));
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, new DateOnly(26, 5, 1), number: "YEAR-26"));
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));

        var response = await user.Client.GetAsync("/api/periods");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var list = (await response.Content.ReadFromJsonAsync<List<PeriodDto>>())!;
        Assert.Equal(March, list.Min(p => p.Start)); // the earliest data from the year 2000 on
    }

    [Fact]
    public async Task The_list_stops_at_the_current_period()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, new DateOnly(9999, 12, 31), number: "YEAR-9999"));
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));

        var list = (await user.Client.GetFromJsonAsync<List<PeriodDto>>("/api/periods"))!;

        Assert.Equal(PeriodCalendar.For(Today, ReportingPeriodLength.Month).Start, list[0].Start); // newest first
        Assert.Equal(March, list[^1].Start);
        // The future-dated invoice still counts in its own period when that period is asked for (D-11).
        Assert.Equal(1, (await GetPeriodAsync(user, new DateOnly(9999, 12, 1)))!.InvoiceCount);
    }

    [Fact]
    public async Task Two_month_periods_start_in_odd_months()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var profile = (await user.Client.GetFromJsonAsync<ProfileDto>("/api/account/profile"))!;
        Assert.Equal(ReportingPeriodLength.Month, profile.ReportingPeriod); // the default
        (await user.Client.PutAsJsonAsync("/api/account/profile",
            new UpdateProfileRequest { Username = profile.Username, ReportingPeriod = ReportingPeriodLength.TwoMonths })).EnsureSuccessStatusCode();

        var january = new DateOnly(2025, 1, 1);
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, new DateOnly(2025, 2, 28), number: "FEB"));
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March, number: "MAR"));

        var janFeb = (await GetPeriodAsync(user, january))!;
        Assert.Equal((new DateOnly(2025, 2, 28), 1), (janFeb.End, janFeb.InvoiceCount));
        var marApr = (await GetPeriodAsync(user, March))!;
        Assert.Equal((new DateOnly(2025, 4, 30), 1), (marApr.End, marApr.InvoiceCount));

        // February is not a period start; neither is the 2nd of a month.
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Client.GetAsync("/api/periods/2025-02-01")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Client.GetAsync("/api/periods/2025-03-02")).StatusCode);

        var list = (await user.Client.GetFromJsonAsync<List<PeriodDto>>("/api/periods"))!;
        Assert.All(list, p => Assert.True(p.Start.Month % 2 == 1 && p.End == p.Start.AddMonths(2).AddDays(-1)));
    }

    [Fact]
    public async Task Switching_the_period_length_keeps_records_and_applies_those_that_match()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));
        await ExportAsync(user, March); // the month of March

        async Task SwitchAsync(ReportingPeriodLength length) =>
            (await user.Client.PutAsJsonAsync("/api/account/profile",
                new UpdateProfileRequest { Username = "periods", ReportingPeriod = length })).EnsureSuccessStatusCode();

        await SwitchAsync(ReportingPeriodLength.TwoMonths);
        var marApr = (await GetPeriodAsync(user, March))!;
        Assert.Equal((PeriodState.Ready, (DateTime?)null), (marApr.State, marApr.ExportedAt)); // March–April: never exported

        await SwitchAsync(ReportingPeriodLength.Month);
        Assert.Equal(PeriodState.AwaitingSend, (await GetPeriodAsync(user, March))!.State); // the March record applies again
    }

    [Fact]
    public async Task A_pending_document_without_a_date_counts_in_the_period_it_was_uploaded_in()
    {
        var (user, _, _) = await NewUserAsync();
        await AddPendingDocumentAsync(user, draftDate: null, uploadedAtUtc: new DateTime(2025, 3, 15, 10, 0, 0, DateTimeKind.Utc));
        await AddPendingDocumentAsync(user, draftDate: null, uploadedAtUtc: new DateTime(2025, 3, 16, 10, 0, 0, DateTimeKind.Utc), OcrStatuses.Failed);
        await AddPendingDocumentAsync(user, draftDate: null, uploadedAtUtc: new DateTime(2025, 3, 17, 10, 0, 0, DateTimeKind.Utc), OcrStatuses.Rejected);

        var march = (await GetPeriodAsync(user, March))!;
        Assert.Equal((PeriodState.Open, 2, 0), (march.State, march.PendingCount, march.InvoiceCount)); // rejected ones don't wait
    }

    [Fact]
    public async Task Another_users_periods_are_never_visible()
    {
        var (owner, supplierId, categoryId) = await NewUserAsync("owner");
        var (other, _, _) = await NewUserAsync("other");
        await owner.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));
        await ExportAsync(owner, March);
        (await MarkSentAsync(owner, March)).EnsureSuccessStatusCode();

        // The other user sees only the current period (no data of their own) and nothing of the owner's.
        var list = (await other.Client.GetFromJsonAsync<List<PeriodDto>>("/api/periods"))!;
        Assert.DoesNotContain(list, p => p.Start == March);
        var march = (await GetPeriodAsync(other, March))!;
        Assert.Equal((PeriodState.NoInvoices, 0, (DateTime?)null, (DateOnly?)null), (march.State, march.InvoiceCount, march.ExportedAt, march.SentAt));
        Assert.Equal(HttpStatusCode.Conflict, (await other.Client.PostAsync($"/api/periods/{March:yyyy-MM-dd}/export", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await other.Client.DeleteAsync($"/api/periods/{March:yyyy-MM-dd}/sent")).StatusCode);

        Assert.Equal(PeriodState.Sent, (await GetPeriodAsync(owner, March))!.State); // untouched
    }

    [Fact]
    public async Task Saving_an_invoice_stamps_created_and_updated()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var before = DateTime.UtcNow;
        var id = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March));
        var created = await factory.WithDbAsync(db => db.Invoices.AsNoTracking().SingleAsync(i => i.Id == id));
        Assert.InRange(created.CreatedAt, before, DateTime.UtcNow);
        Assert.Equal(created.CreatedAt, created.UpdatedAt);

        (await user.Client.PutAsJsonAsync($"/api/invoices/{id}", Invoice(supplierId, categoryId, March, number: "EDITED")))
            .EnsureSuccessStatusCode();
        var edited = await factory.WithDbAsync(db => db.Invoices.AsNoTracking().SingleAsync(i => i.Id == id));
        Assert.Equal(created.CreatedAt, edited.CreatedAt);
        Assert.True(edited.UpdatedAt > created.UpdatedAt);
    }
}
