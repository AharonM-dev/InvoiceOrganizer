using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using API.Constants;
using API.DTOs;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.DTOs.Periods;
using API.Entities;
using API.Services.Documents;
using API.Services.Extraction;
using API.Services.Periods;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary>
/// The waiting list (<c>GET api/documents/waiting</c>) and the period summary's pending part read a document in the
/// queue by the same rule (<see cref="PendingDrafts"/>), so the two agree.
/// </summary>
public class PendingDraftsTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly DateOnly March = new(2025, 3, 1);
    private static readonly DateOnly June = new(2025, 6, 1);
    private static readonly DateTime UploadedInJune = new(2025, 6, 1, 9, 0, 0, DateTimeKind.Utc);

    private static ExtractedData MarchDraft(Action<ExtractedData>? edit = null)
    {
        var draft = FakeInvoiceExtractor.CleanInvoice(new DateOnly(2025, 3, 10));
        draft.InvoiceDate = new DateOnly(2025, 3, 10);
        edit?.Invoke(draft);
        return draft;
    }

    private Task AddDocumentAsync(TestUser user, string status, DateTime uploadedAtUtc, string? extractedJson) =>
        factory.WithDbAsync(async db =>
        {
            db.UploadedDocuments.Add(new UploadedDocument
            {
                UserId = user.Id,
                FilePath = $"uploads/{user.Id}/{Guid.NewGuid():N}.png",
                UploadedAt = uploadedAtUtc,
                OcrStatus = status,
                ExtractedJson = extractedJson,
            });
            await db.SaveChangesAsync();
        });

    private static async Task<List<WaitingItemDto>> WaitingAsync(TestUser user) =>
        (await user.Client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;

    private static async Task<PendingSummary> PendingInAsync(TestUser user, DateOnly start)
    {
        var response = await user.Client.GetAsync($"/api/periods/{start:yyyy-MM-dd}/summary");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<PeriodSummaryDto>())!.Pending;
    }

    private static DateOnly LocalDate(DateTime utc) => PendingDrafts.LocalDate(utc, TimeZoneInfo.Local);

    /// <summary>The month the June upload falls in, in the server's zone (June itself, unless far behind UTC).</summary>
    private static DateOnly UploadMonth => PeriodCalendar.For(LocalDate(UploadedInJune), ReportingPeriodLength.Month).Start;

    [Fact]
    public async Task Only_the_queue_statuses_are_in_both_one_row_each()
    {
        // One document in every status, uploaded in June with no draft: only reading, to review and failed are in
        // the queue (PendingDrafts.Statuses, read through EF's Contains in both endpoints).
        var user = await factory.RegisterUserAsync("drafts");
        foreach (var status in OcrStatuses.All)
            await AddDocumentAsync(user, status, UploadedInJune, extractedJson: null);

        var waiting = await WaitingAsync(user);

        Assert.Equal(3, waiting.Count);
        Assert.Equal(new PendingSummary(3, 0, 0m), await PendingInAsync(user, UploadMonth));
    }

    [Theory]
    [InlineData(OcrStatuses.Failed)]
    [InlineData(OcrStatuses.Pending)]
    public async Task A_document_reading_or_failed_with_an_old_draft_counts_by_upload_date_in_both(string status)
    {
        var user = await factory.RegisterUserAsync("drafts");
        // A failed retry leaves the old draft, dated March with a total, stored.
        await AddDocumentAsync(user, status, UploadedInJune, JsonSerializer.Serialize(MarchDraft()));

        var item = Assert.Single(await WaitingAsync(user));
        Assert.Equal((LocalDate(UploadedInJune), true, (decimal?)null), (item.Date, item.DateIsUploadDate, item.EstimatedTotal));

        // The period summary counts it where the waiting list dates it, and with no estimate.
        Assert.Equal(new PendingSummary(1, 0, 0m), await PendingInAsync(user, UploadMonth));
        Assert.Equal(new PendingSummary(0, 0, 0m), await PendingInAsync(user, March));
    }

    [Fact]
    public async Task A_draft_with_no_total_is_estimated_by_pre_vat_plus_vat_in_both()
    {
        var user = await factory.RegisterUserAsync("drafts");
        await AddDocumentAsync(user, OcrStatuses.PendingValidation, UploadedInJune,
            JsonSerializer.Serialize(MarchDraft(d => { d.Total = null; d.Subtotal = 100m; d.VatAmount = 17m; })));

        var item = Assert.Single(await WaitingAsync(user));
        Assert.Equal((new DateOnly(2025, 3, 10), (decimal?)117m), (item.Date, item.EstimatedTotal));
        Assert.Equal(new PendingSummary(1, 1, 117m), await PendingInAsync(user, March));
    }

    [Fact]
    public async Task An_unreadable_draft_counts_by_upload_date_with_no_estimate_in_both()
    {
        var user = await factory.RegisterUserAsync("drafts");
        await AddDocumentAsync(user, OcrStatuses.PendingValidation, UploadedInJune, "{ not json");

        var item = Assert.Single(await WaitingAsync(user));
        Assert.Equal((LocalDate(UploadedInJune), true, (decimal?)null, 0), (item.Date, item.DateIsUploadDate, item.EstimatedTotal, item.CheckCount));
        Assert.Equal(new PendingSummary(1, 0, 0m), await PendingInAsync(user, UploadMonth));
    }

    [Fact]
    public async Task An_upload_just_after_local_midnight_counts_on_the_local_date_in_both()
    {
        var user = await factory.RegisterUserAsync("drafts");
        // 00:30 on 1 July in the server's zone; in a zone ahead of UTC that is still 30 June in UTC.
        var justAfterMidnight = TimeZoneInfo.ConvertTimeToUtc(new DateTime(2025, 7, 1, 0, 30, 0), TimeZoneInfo.Local);
        await AddDocumentAsync(user, OcrStatuses.Failed, justAfterMidnight, null);

        Assert.Equal(new DateOnly(2025, 7, 1), Assert.Single(await WaitingAsync(user)).Date);
        Assert.Equal(new PendingSummary(1, 0, 0m), await PendingInAsync(user, new DateOnly(2025, 7, 1)));
        Assert.Equal(new PendingSummary(0, 0, 0m), await PendingInAsync(user, June));
    }

    [Fact]
    public async Task An_invoice_waiting_for_review_still_counts_in_the_period_but_not_in_the_waiting_list()
    {
        var user = await factory.RegisterUserAsync("drafts");
        var supplierId = await user.CreateSupplierAsync();
        var id = await user.CreateManualInvoiceAsync(new SaveInvoiceRequest
        {
            SupplierId = supplierId, InvoiceNumber = "PR-1", InvoiceDate = new DateOnly(2025, 3, 5),
            CategoryId = (await user.GetCategoriesAsync()).First().Id, Total = 59m,
            Items = [new() { Name = "Line", UnitPrice = 50m, Quantity = 1m }],
        });
        await factory.WithDbAsync(db => db.Invoices.Where(i => i.Id == id)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Status, InvoiceStatus.PendingReview)));

        Assert.Empty(await WaitingAsync(user));
        Assert.Equal(new PendingSummary(1, 1, 59m), await PendingInAsync(user, March));
    }

    [Fact]
    public async Task Another_users_documents_are_never_counted()
    {
        var other = await factory.RegisterUserAsync("other");
        await AddDocumentAsync(other, OcrStatuses.PendingValidation, UploadedInJune, JsonSerializer.Serialize(MarchDraft()));
        await AddDocumentAsync(other, OcrStatuses.Failed, UploadedInJune, null);
        var user = await factory.RegisterUserAsync("drafts");

        Assert.Empty(await WaitingAsync(user));
        Assert.Equal(new PendingSummary(0, 0, 0m), await PendingInAsync(user, March));
        Assert.Equal(new PendingSummary(0, 0, 0m), await PendingInAsync(user, UploadMonth));
    }

    [Fact]
    public async Task The_json_carries_kebab_case_codes()
    {
        var user = await factory.RegisterUserAsync("drafts");
        await AddDocumentAsync(user, OcrStatuses.PendingValidation, UploadedInJune, JsonSerializer.Serialize(MarchDraft()));

        Assert.Contains("\"status\":\"to-review\"", await user.Client.GetStringAsync("/api/documents/waiting"));
        // March is over and something in it waits for review.
        Assert.Contains("\"state\":\"open\"", await user.Client.GetStringAsync("/api/periods/2025-03-01"));
    }
}
