using System.Net;
using System.Net.Http.Json;
using API.Constants;
using API.DTOs.Documents;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary>
/// Reject / retry follow the document lifecycle:
/// reject from PendingValidation or Failed; retry only from Failed.
/// </summary>
public class DocumentStatusTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Reject_moves_a_pending_document_out_of_the_review_list_once()
    {
        var user = await factory.RegisterUserAsync();
        var documentId = await user.UploadAsync();
        await user.WaitForDraftAsync(documentId);

        var reject = await user.Client.PostAsync($"/api/documents/{documentId}/reject", null);
        var rejectAgain = await user.Client.PostAsync($"/api/documents/{documentId}/reject", null);

        Assert.Equal(HttpStatusCode.NoContent, reject.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, rejectAgain.StatusCode);
        Assert.Equal(OcrStatuses.Rejected, await StatusOf(documentId));
        Assert.DoesNotContain(await PendingList(user), d => d.Id == documentId);

        // A rejected document can no longer be saved as an invoice.
        Assert.Equal(HttpStatusCode.Conflict, (await user.Client.GetAsync($"/api/ocr/draft/{documentId}")).StatusCode);
    }

    [Fact]
    public async Task Retry_is_allowed_only_from_failed()
    {
        var user = await factory.RegisterUserAsync();
        var documentId = await user.UploadAsync();
        await user.WaitForDraftAsync(documentId);

        // PendingValidation → retry refused.
        Assert.Equal(HttpStatusCode.Conflict, (await user.Client.PostAsync($"/api/documents/{documentId}/retry", null)).StatusCode);

        // Failed → retry accepted, and the worker produces a fresh draft.
        await SetStatus(documentId, OcrStatuses.Failed);
        var retry = await user.Client.PostAsync($"/api/documents/{documentId}/retry", null);
        Assert.Equal(HttpStatusCode.Accepted, retry.StatusCode);
        await user.WaitForDraftAsync(documentId);

        // Saved and Rejected → retry refused.
        await SetStatus(documentId, OcrStatuses.Saved);
        Assert.Equal(HttpStatusCode.Conflict, (await user.Client.PostAsync($"/api/documents/{documentId}/retry", null)).StatusCode);
        await SetStatus(documentId, OcrStatuses.Rejected);
        Assert.Equal(HttpStatusCode.Conflict, (await user.Client.PostAsync($"/api/documents/{documentId}/retry", null)).StatusCode);
    }

    [Fact]
    public async Task A_failed_document_can_be_rejected_but_a_saved_one_cannot()
    {
        var user = await factory.RegisterUserAsync();
        var failedId = await user.UploadAsync();
        await user.WaitForDraftAsync(failedId);
        await SetStatus(failedId, OcrStatuses.Failed);

        var supplierId = await user.CreateSupplierAsync();
        var savedId = await user.UploadAsync();
        (await user.SaveDraftAsync(await user.PrepareDraftAsync(savedId, supplierId))).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.NoContent, (await user.Client.PostAsync($"/api/documents/{failedId}/reject", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await user.Client.PostAsync($"/api/documents/{savedId}/reject", null)).StatusCode);
        Assert.Equal(OcrStatuses.Saved, await StatusOf(savedId));
    }

    private static async Task<List<DocumentListItemDto>> PendingList(TestUser user) =>
        (await user.Client.GetFromJsonAsync<List<DocumentListItemDto>>("/api/documents"))!;

    private Task<string> StatusOf(int documentId) =>
        factory.WithDbAsync(db => db.UploadedDocuments.Where(d => d.Id == documentId).Select(d => d.OcrStatus).SingleAsync());

    private Task SetStatus(int documentId, string status) =>
        factory.WithDbAsync(db => db.UploadedDocuments.Where(d => d.Id == documentId)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.OcrStatus, status)));
}
