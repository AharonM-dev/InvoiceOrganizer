using System.Text.Json;
using API.Constants;
using API.Services.Documents;
using API.Services.Extraction;

namespace API.Tests.Unit;

public class PendingDraftsTests
{
    private static readonly DateOnly InvoiceDate = new(2025, 3, 10);
    private static readonly DateTime UploadedAt = new(2025, 6, 1, 9, 0, 0, DateTimeKind.Utc);

    /// <summary>A fixed zone two hours ahead of UTC, standing in for the server's local one.</summary>
    private static readonly TimeZoneInfo PlusTwo = TimeZoneInfo.CreateCustomTimeZone("test+2", TimeSpan.FromHours(2), "test+2", "test+2");

    private static string Draft(Action<API.DTOs.Ocr.ExtractedData>? edit = null)
    {
        var draft = FakeInvoiceExtractor.CleanInvoice(InvoiceDate);
        draft.InvoiceDate = InvoiceDate;
        edit?.Invoke(draft);
        return JsonSerializer.Serialize(draft);
    }

    [Fact]
    public void The_queue_statuses_are_read_only()
    {
        Assert.Equal([OcrStatuses.Pending, OcrStatuses.PendingValidation, OcrStatuses.Failed], PendingDrafts.Statuses);
        // A caller can't change the shared list (T-8 e). Checked without writing to it: were the list
        // ever an array again, a write would succeed and change it for every other test. The
        // non-generic IList is asked on purpose: an array answers true to ICollection<T>.IsReadOnly
        // (its length is fixed) but false here, since its items can be replaced.
        Assert.True(((System.Collections.IList)PendingDrafts.Statuses).IsReadOnly);
    }

    [Fact]
    public void A_document_waiting_for_review_counts_by_its_draft()
    {
        var pending = PendingDrafts.Read(OcrStatuses.PendingValidation, Draft(), UploadedAt, TimeZoneInfo.Utc);

        Assert.NotNull(pending.Draft);
        Assert.Equal((InvoiceDate, false), (pending.Date, pending.DateIsUploadDate));
        Assert.Equal(FakeInvoiceExtractor.CleanInvoice(InvoiceDate).Total, pending.Estimate);
    }

    [Theory]
    [InlineData(OcrStatuses.Failed)]
    [InlineData(OcrStatuses.Pending)]
    public void A_document_reading_or_failed_ignores_an_old_draft(string status)
    {
        // A failed retry leaves the previous draft stored.
        var pending = PendingDrafts.Read(status, Draft(), UploadedAt, TimeZoneInfo.Utc);

        Assert.Null(pending.Draft);
        Assert.Equal((new DateOnly(2025, 6, 1), true, (decimal?)null), (pending.Date, pending.DateIsUploadDate, pending.Estimate));
    }

    [Fact]
    public void A_draft_with_no_total_is_estimated_by_pre_vat_plus_vat_only_when_both_are_known()
    {
        Assert.Equal(117m, PendingDrafts.Read(OcrStatuses.PendingValidation,
            Draft(d => { d.Total = null; d.Subtotal = 100m; d.VatAmount = 17m; }), UploadedAt, TimeZoneInfo.Utc).Estimate);
        Assert.Null(PendingDrafts.Read(OcrStatuses.PendingValidation,
            Draft(d => { d.Total = null; d.Subtotal = 100m; d.VatAmount = null; }), UploadedAt, TimeZoneInfo.Utc).Estimate);
    }

    [Theory]
    [InlineData("{ not json")]
    [InlineData("")]
    [InlineData(null)]
    public void An_unreadable_draft_counts_by_the_upload_date_with_no_estimate(string? json)
    {
        var pending = PendingDrafts.Read(OcrStatuses.PendingValidation, json, UploadedAt, TimeZoneInfo.Utc);

        Assert.Null(pending.Draft);
        Assert.Equal((new DateOnly(2025, 6, 1), true, (decimal?)null), (pending.Date, pending.DateIsUploadDate, pending.Estimate));
    }

    [Fact]
    public void An_upload_just_after_local_midnight_takes_the_local_date()
    {
        // 00:30 on 1 July locally is still 30 June in UTC.
        var justAfterMidnight = new DateTime(2025, 6, 30, 22, 30, 0, DateTimeKind.Utc);

        Assert.Equal(new DateOnly(2025, 7, 1), PendingDrafts.Read(OcrStatuses.Failed, null, justAfterMidnight, PlusTwo).Date);
        Assert.Equal(new DateOnly(2025, 6, 30), PendingDrafts.Read(OcrStatuses.Failed, null, justAfterMidnight, TimeZoneInfo.Utc).Date);
        // Stored times come back from SQLite as Unspecified: they are read as UTC.
        Assert.Equal(new DateOnly(2025, 7, 1), PendingDrafts.LocalDate(DateTime.SpecifyKind(justAfterMidnight, DateTimeKind.Unspecified), PlusTwo));
    }
}
