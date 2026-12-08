using System.Net;
using API.Tests.Infrastructure;

namespace API.Tests.Integration;

/// <summary>Another user's data is invisible: every lookup by id answers 404, never 403.</summary>
public class UserIsolationTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Other_user_gets_404_for_invoice_draft_and_files()
    {
        var owner = await factory.RegisterUserAsync("owner");
        var intruder = await factory.RegisterUserAsync("intruder");

        var supplierId = await owner.CreateSupplierAsync();
        var invoiceId = await owner.CreateInvoiceAsync(supplierId);
        var pendingDocumentId = await owner.UploadAsync();
        await owner.WaitForDraftAsync(pendingDocumentId);

        // The owner can read everything.
        Assert.Equal(HttpStatusCode.OK, (await owner.Client.GetAsync($"/api/invoices/{invoiceId}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.Client.GetAsync($"/api/ocr/draft/{pendingDocumentId}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.Client.GetAsync($"/api/documents/{pendingDocumentId}/file")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await owner.Client.GetAsync($"/api/documents/by-invoice/{invoiceId}/file")).StatusCode);

        // The other user gets 404 for the same ids.
        Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.GetAsync($"/api/invoices/{invoiceId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.GetAsync($"/api/ocr/draft/{pendingDocumentId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.GetAsync($"/api/documents/{pendingDocumentId}/file")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.GetAsync($"/api/documents/by-invoice/{invoiceId}/file")).StatusCode);

        // And cannot change them either.
        Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.PostAsync($"/api/documents/{pendingDocumentId}/reject", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.DeleteAsync($"/api/invoices/{invoiceId}")).StatusCode);
    }

    [Fact]
    public async Task Requests_without_a_token_are_rejected()
    {
        var anonymous = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/invoices")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/documents/1/file")).StatusCode);
    }
}
