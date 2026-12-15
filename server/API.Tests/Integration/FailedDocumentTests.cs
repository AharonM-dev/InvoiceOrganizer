using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using API.Constants;
using API.DTOs;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.Entities;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary>
/// Filling a failed document by hand (spec §4.3 "מלא ידנית") through <c>POST api/ocr/validate</c>, and the
/// <c>code</c> on the 409s of the draft and the save.
/// </summary>
public class FailedDocumentTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private Task<int> AddDocumentAsync(TestUser user, string status, string? failureCode = null, ExtractedData? draft = null) =>
        factory.WithDbAsync(async db =>
        {
            var document = new UploadedDocument
            {
                UserId = user.Id,
                FilePath = $"uploads/{user.Id}/{Guid.NewGuid():N}.pdf",
                UploadedAt = DateTime.UtcNow,
                OcrStatus = status,
                FailureCode = failureCode,
                ProcessingError = status == OcrStatuses.Failed ? "לא הצלחנו לקרוא" : null,
                ExtractedJson = draft is null ? null : JsonSerializer.Serialize(draft),
            };
            db.UploadedDocuments.Add(document);
            await db.SaveChangesAsync();
            return document.Id;
        });

    /// <summary>What a user types after a failed read: no lines, a total, a new supplier by name.</summary>
    private static ExtractedData FilledByHand(int documentId) => new()
    {
        UploadedDocumentId = documentId,
        SupplierName = "ספק מהקובץ",
        SupplierTaxId = "514713288",
        InvoiceNumber = "HAND-1",
        InvoiceDate = new DateOnly(2026, 11, 20),
        DocumentType = DocumentType.TaxInvoice,
        Total = 236m,
    };

    private static async Task<JsonElement> ConflictAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>())!;
    }

    private Task<string> StatusOfAsync(int documentId) =>
        factory.WithDbAsync(db => db.UploadedDocuments.AsNoTracking()
            .Where(d => d.Id == documentId).Select(d => d.OcrStatus).SingleAsync());

    [Fact]
    public async Task A_failed_document_filled_by_hand_is_saved_as_an_approved_invoice_with_its_file()
    {
        var user = await factory.RegisterUserAsync("failed");
        var documentId = await AddDocumentAsync(user, OcrStatuses.Failed, FailureCodes.Unreadable);

        var response = await user.SaveDraftAsync(FilledByHand(documentId));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoiceId = (await response.Content.ReadFromJsonAsync<ValidationResult>())!.InvoiceId!.Value;
        var invoice = (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{invoiceId}"))!;
        Assert.Equal((InvoiceStatus.Approved, (int?)documentId, true), (invoice.Status, invoice.UploadedDocumentId, invoice.HasFile));
        Assert.Equal(("ספק מהקובץ", (decimal?)236m), (invoice.SupplierName, invoice.Total));
        Assert.Empty(invoice.Items);
        Assert.Null(invoice.FieldSources); // nothing was extracted to compare with
        Assert.Equal(OcrStatuses.Saved, await StatusOfAsync(documentId));

        var filePath = await factory.WithDbAsync(db => db.UploadedDocuments.AsNoTracking()
            .Where(d => d.Id == documentId).Select(d => d.FilePath).SingleAsync());
        var invoiceFile = await factory.WithDbAsync(db => db.Invoices.AsNoTracking()
            .Where(i => i.Id == invoiceId).Select(i => i.FilePath).SingleAsync());
        Assert.Equal(filePath, invoiceFile);
    }

    [Fact]
    public async Task A_stale_draft_left_on_a_failed_document_is_not_compared_with_the_typed_invoice()
    {
        var user = await factory.RegisterUserAsync("failed");
        var stale = FilledByHand(0);
        stale.Total = 999m;
        var documentId = await AddDocumentAsync(user, OcrStatuses.Failed, draft: stale);

        var response = await user.SaveDraftAsync(FilledByHand(documentId));

        response.EnsureSuccessStatusCode();
        var invoiceId = (await response.Content.ReadFromJsonAsync<ValidationResult>())!.InvoiceId;
        var invoice = (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{invoiceId}"))!;
        Assert.Null(invoice.FieldSources);
    }

    [Fact]
    public async Task Two_concurrent_saves_of_a_failed_document_make_one_invoice()
    {
        var user = await factory.RegisterUserAsync("failed");
        var documentId = await AddDocumentAsync(user, OcrStatuses.Failed);

        var responses = await Task.WhenAll(
            user.SaveDraftAsync(FilledByHand(documentId)),
            user.SaveDraftAsync(FilledByHand(documentId)));

        var saved = Assert.Single(responses, r => r.StatusCode == HttpStatusCode.OK);
        var invoiceId = (await saved.Content.ReadFromJsonAsync<ValidationResult>())!.InvoiceId;
        var conflict = await ConflictAsync(Assert.Single(responses, r => r != saved));
        Assert.Equal("saved", conflict.GetProperty("code").GetString());
        Assert.Equal(invoiceId, conflict.GetProperty("invoiceId").GetInt32());
        Assert.Single((await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices"))!);
    }

    [Fact]
    public async Task A_document_being_read_again_is_not_saved()
    {
        var user = await factory.RegisterUserAsync("failed");
        var documentId = await AddDocumentAsync(user, OcrStatuses.Pending);

        var conflict = await ConflictAsync(await user.SaveDraftAsync(FilledByHand(documentId)));

        Assert.Equal("reading", conflict.GetProperty("code").GetString());
        Assert.Equal("המסמך עדיין בעיבוד. נסה שוב בעוד רגע.", conflict.GetProperty("detail").GetString());
        Assert.Equal(OcrStatuses.Pending, await StatusOfAsync(documentId));
        Assert.Empty((await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices"))!);
    }

    [Fact]
    public async Task The_draft_409_says_why_there_is_no_draft()
    {
        var user = await factory.RegisterUserAsync("failed");
        var serviceDown = await AddDocumentAsync(user, OcrStatuses.Failed, FailureCodes.ServiceUnavailable);
        var noCode = await AddDocumentAsync(user, OcrStatuses.Failed);
        var rejected = await AddDocumentAsync(user, OcrStatuses.Rejected);
        var reading = await AddDocumentAsync(user, OcrStatuses.Pending);
        var supplierId = await user.CreateSupplierAsync();
        var savedDocument = await user.UploadAsync();
        var savedResponse = await user.SaveDraftAsync(await user.PrepareDraftAsync(savedDocument, supplierId));
        var invoiceId = (await savedResponse.Content.ReadFromJsonAsync<ValidationResult>())!.InvoiceId;

        async Task<JsonElement> DraftConflictAsync(int id) => await ConflictAsync(await user.Client.GetAsync($"/api/ocr/draft/{id}"));

        var failed = await DraftConflictAsync(serviceDown);
        Assert.Equal(("failed", "service-unavailable"), (failed.GetProperty("code").GetString(), failed.GetProperty("failureCode").GetString()));
        Assert.Equal("עיבוד המסמך נכשל, ולכן אין טיוטה לשמירה.", failed.GetProperty("detail").GetString());

        var unreadable = await DraftConflictAsync(noCode);
        Assert.Equal(("failed", "unreadable"), (unreadable.GetProperty("code").GetString(), unreadable.GetProperty("failureCode").GetString()));

        var saved = await DraftConflictAsync(savedDocument);
        Assert.Equal("saved", saved.GetProperty("code").GetString());
        Assert.Equal(invoiceId, saved.GetProperty("invoiceId").GetInt32());

        Assert.Equal("rejected", (await DraftConflictAsync(rejected)).GetProperty("code").GetString());
        Assert.Equal("reading", (await DraftConflictAsync(reading)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Another_users_document_is_not_found_never_a_conflict()
    {
        var owner = await factory.RegisterUserAsync("owner");
        var intruder = await factory.RegisterUserAsync("intruder");
        var failed = await AddDocumentAsync(owner, OcrStatuses.Failed);
        var rejected = await AddDocumentAsync(owner, OcrStatuses.Rejected);

        foreach (var id in new[] { failed, rejected })
        {
            Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.GetAsync($"/api/ocr/draft/{id}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await intruder.SaveDraftAsync(FilledByHand(id))).StatusCode);
        }

        Assert.Equal(OcrStatuses.Failed, await StatusOfAsync(failed));
        Assert.Empty((await intruder.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices"))!);
    }
}
