using System.Net.Http.Json;
using System.Text.Json;
using API.Constants;
using API.Controllers;
using API.DTOs;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.Entities;
using API.Services.Extraction;
using API.Tests.Infrastructure;

namespace API.Tests.Integration;

/// <summary><c>GET api/documents/waiting</c>: "מחכה לך" as one item per document, with codes (spec §3, §4.1 area 1).</summary>
public class WaitingListTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly DateTime Base = new(2025, 6, 1, 9, 0, 0, DateTimeKind.Utc);

    private Task<int> AddDocumentAsync(TestUser user, string status, DateTime uploadedAtUtc,
        ExtractedData? draft = null, string? error = null, string extension = ".png", string? failureCode = null) =>
        factory.WithDbAsync(async db =>
        {
            var document = new UploadedDocument
            {
                UserId = user.Id,
                FilePath = $"uploads/{user.Id}/{Guid.NewGuid():N}{extension}",
                UploadedAt = uploadedAtUtc,
                OcrStatus = status,
                ExtractedJson = draft is null ? null : JsonSerializer.Serialize(draft),
                ProcessingError = error,
                FailureCode = failureCode,
            };
            db.UploadedDocuments.Add(document);
            await db.SaveChangesAsync();
            return document.Id;
        });

    private static async Task<List<WaitingItemDto>> WaitingAsync(TestUser user) =>
        (await user.Client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;

    [Fact]
    public async Task Each_status_is_one_item_newest_first()
    {
        var user = await factory.RegisterUserAsync("waiting");
        var today = DateOnly.FromDateTime(DateTime.Now);
        var reading = await AddDocumentAsync(user, OcrStatuses.Pending, Base.AddHours(3), extension: ".pdf");
        var toReview = await AddDocumentAsync(user, OcrStatuses.PendingValidation, Base.AddHours(2),
            FakeInvoiceExtractor.NeedsAttentionInvoice(today));
        var failed = await AddDocumentAsync(user, OcrStatuses.Failed, Base.AddHours(1), error: InvoiceExtractionException.DefaultUserMessage);
        // Not waiting: never listed.
        await AddDocumentAsync(user, OcrStatuses.Saved, Base.AddHours(4));
        await AddDocumentAsync(user, OcrStatuses.Rejected, Base.AddHours(5));

        var items = await WaitingAsync(user);

        Assert.Equal([reading, toReview, failed], items.Select(i => i.Id));
        Assert.Equal([WaitingStatus.Reading, WaitingStatus.ToReview, WaitingStatus.Failed], items.Select(i => i.Status));

        var read = items[0];
        Assert.Equal((null, null, 0, "pdf", null), (read.SupplierName, read.EstimatedTotal, read.CheckCount, read.FileType, read.FailureCode));
        Assert.True(read.DateIsUploadDate);

        var review = items[1];
        Assert.Equal(("חברת הדגמה לציוד משרדי בע״מ", 1179.88m, today.AddDays(-10), false),
            (review.SupplierName, review.EstimatedTotal, review.Date, review.DateIsUploadDate));
        Assert.Equal(2, review.CheckCount);
        Assert.Equal([CheckCodes.LinesVsSubtotal, CheckCodes.TaxIdCheckDigit], review.Checks.Select(c => c.Code));
        Assert.Null(review.FailureCode);

        Assert.Equal((FailureCodes.Unreadable, 0), (items[2].FailureCode, items[2].CheckCount));
    }

    [Fact]
    public async Task A_draft_counts_the_checks_its_review_shows()
    {
        var user = await factory.RegisterUserAsync("waiting");
        var other = await factory.RegisterUserAsync("waiting");
        var today = DateOnly.FromDateTime(DateTime.Now);
        var draft = FakeInvoiceExtractor.NeedsAttentionInvoice(today);
        // An earlier approval created the supplier (its ח.פ. is on file, so not checked again, B4) and this invoice.
        var supplierId = await user.CreateSupplierAsync(draft.SupplierName!, taxId: null);
        var saved = await user.CreateManualInvoiceAsync(new SaveInvoiceRequest
        {
            SupplierId = supplierId, InvoiceNumber = "DEMO-2002", InvoiceDate = today, Total = 50m,
            Items = [new() { Name = "Line", UnitPrice = 50m, Quantity = 1m }],
        });
        await AddDocumentAsync(user, OcrStatuses.PendingValidation, Base, draft);

        var item = Assert.Single(await WaitingAsync(user));

        Assert.Equal(2, item.CheckCount);
        Assert.Equal([CheckCodes.LinesVsSubtotal, CheckCodes.DuplicateInvoice], item.Checks.Select(c => c.Code));
        Assert.Equal(saved, item.Checks[1].InvoiceId);

        // The invoice screen asks the same question as the user edits: trimmed, never itself, never a blank number,
        // never another user's invoice.
        async Task<int?> DuplicateOf(TestUser asker, string query) =>
            (await asker.Client.GetFromJsonAsync<DuplicateInvoiceResult>($"/api/invoices/duplicate?{query}"))!.InvoiceId;
        Assert.Equal(saved, await DuplicateOf(user, $"supplierId={supplierId}&invoiceNumber=%20DEMO-2002%20"));
        Assert.Null(await DuplicateOf(user, $"supplierId={supplierId}&invoiceNumber=DEMO-2002&excludeId={saved}"));
        Assert.Null(await DuplicateOf(user, $"supplierId={supplierId}&invoiceNumber=%20"));
        Assert.Null(await DuplicateOf(user, "invoiceNumber=DEMO-2002"));
        Assert.Null(await DuplicateOf(other, $"supplierId={supplierId}&invoiceNumber=DEMO-2002"));
    }

    [Fact]
    public async Task A_draft_with_no_supplier_or_total_has_neither()
    {
        var user = await factory.RegisterUserAsync("waiting");
        // Only a subtotal: no estimate (the same rule as the period summary). No date: the upload date stands in.
        await AddDocumentAsync(user, OcrStatuses.PendingValidation, Base,
            new ExtractedData { SupplierName = "  ", Subtotal = 100m, Items = [new() { UnitPrice = 100m }] });

        var item = Assert.Single(await WaitingAsync(user));

        Assert.Equal((null, null), (item.SupplierName, item.EstimatedTotal));
        Assert.True(item.DateIsUploadDate);
        Assert.Equal(DateOnly.FromDateTime(Base.ToLocalTime()), item.Date);
        Assert.Equal([CheckCodes.NoDate], item.Checks.Select(c => c.Code));
    }

    [Fact]
    public async Task Pre_vat_plus_vat_estimates_a_draft_with_no_total()
    {
        var user = await factory.RegisterUserAsync("waiting");
        await AddDocumentAsync(user, OcrStatuses.PendingValidation, Base,
            new ExtractedData { Subtotal = 100m, VatAmount = 18m, InvoiceDate = new DateOnly(2025, 5, 20) });

        var item = Assert.Single(await WaitingAsync(user));

        Assert.Equal((118m, new DateOnly(2025, 5, 20)), (item.EstimatedTotal, item.Date));
    }

    [Theory]
    [InlineData(FailureCodes.UnsupportedFile)]
    [InlineData(FailureCodes.ServiceUnavailable)]
    [InlineData(FailureCodes.Unreadable)]
    public async Task A_failure_shows_the_code_the_worker_stored(string code)
    {
        var user = await factory.RegisterUserAsync("waiting");
        await AddDocumentAsync(user, OcrStatuses.Failed, Base, error: InvoiceExtractionException.DefaultUserMessage, failureCode: code);

        var item = Assert.Single(await WaitingAsync(user));

        Assert.Equal((WaitingStatus.Failed, code), (item.Status, item.FailureCode));
    }

    [Theory]
    [InlineData("סוג הקובץ אינו נתמך בחילוץ האוטומטי.")] // the message text no longer decides the code
    [InlineData(null)]
    public async Task A_failure_with_no_stored_code_is_unreadable(string? error)
    {
        var user = await factory.RegisterUserAsync("waiting");
        await AddDocumentAsync(user, OcrStatuses.Failed, Base, error: error);

        var item = Assert.Single(await WaitingAsync(user));

        Assert.Equal((WaitingStatus.Failed, FailureCodes.Unreadable), (item.Status, item.FailureCode));
    }

    [Fact]
    public async Task An_uploaded_document_shows_up_for_review_and_the_json_has_codes()
    {
        var user = await factory.RegisterUserAsync("waiting");
        var documentId = await user.UploadAsync();
        await user.WaitForDraftAsync(documentId);

        var json = await user.Client.GetStringAsync("/api/documents/waiting");

        var item = Assert.Single(JsonSerializer.Deserialize<List<WaitingItemDto>>(json, JsonSerializerOptions.Web)!);
        Assert.Equal((documentId, WaitingStatus.ToReview), (item.Id, item.Status));
        Assert.NotNull(item.SupplierName);
        Assert.Contains("\"status\":\"to-review\"", json);
    }

    [Fact]
    public async Task Another_users_documents_never_appear()
    {
        var other = await factory.RegisterUserAsync("intruder");
        await AddDocumentAsync(other, OcrStatuses.Pending, Base);
        await AddDocumentAsync(other, OcrStatuses.PendingValidation, Base, FakeInvoiceExtractor.CleanInvoice(new DateOnly(2025, 6, 1)));
        await AddDocumentAsync(other, OcrStatuses.Failed, Base, failureCode: FailureCodes.ServiceUnavailable);

        var user = await factory.RegisterUserAsync("owner");
        var own = await AddDocumentAsync(user, OcrStatuses.Pending, Base);

        Assert.Equal([own], (await WaitingAsync(user)).Select(i => i.Id));
    }
}
