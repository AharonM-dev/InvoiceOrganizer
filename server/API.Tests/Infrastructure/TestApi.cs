using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using API.DTOs;
using API.DTOs.Ocr;

namespace API.Tests.Infrastructure;

/// <summary>A registered user with an authenticated client.</summary>
public sealed record TestUser(string Id, string Email, string Password, HttpClient Client);

/// <summary>Small helpers that drive the API the same way the Angular client does.</summary>
public static class TestApi
{
    public static async Task<TestUser> RegisterUserAsync(this ApiFactory factory, string name = "user")
    {
        var email = $"{name}-{Guid.NewGuid():N}@example.test";
        const string password = "Test-Password-1";

        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/account/register",
            new RegisterDTO { Username = name, Email = email, Password = password });
        response.EnsureSuccessStatusCode();

        var user = (await response.Content.ReadFromJsonAsync<UserDto>())!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", user.Token);
        return new TestUser(user.Id, email, password, client);
    }

    /// <summary>Uploads a small file; the Fake provider ignores its content (only its hash picks a scenario).</summary>
    public static async Task<int> UploadAsync(this TestUser user, string fileName = "invoice.png")
    {
        var bytes = System.Text.Encoding.UTF8.GetBytes($"fake document {Guid.NewGuid()}");
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        form.Add(file, "file", fileName);

        var response = await user.Client.PostAsync("/api/upload", form);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<UploadResponse>();
        return body!.UploadedDocumentId;
    }

    /// <summary>Polls the draft endpoint until the background worker has processed the document.</summary>
    public static async Task<ExtractedData> WaitForDraftAsync(this TestUser user, int documentId)
    {
        var deadline = DateTime.UtcNow.AddSeconds(15);
        while (DateTime.UtcNow < deadline)
        {
            var response = await user.Client.GetAsync($"/api/ocr/draft/{documentId}");
            if (response.StatusCode == HttpStatusCode.OK)
                return (await response.Content.ReadFromJsonAsync<ExtractedData>())!;

            // 409 means "still processing"; anything else is a real failure.
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            await Task.Delay(50);
        }

        throw new TimeoutException($"Document {documentId} was not processed in time.");
    }

    public static async Task<List<CategoryDto>> GetCategoriesAsync(this TestUser user) =>
        (await user.Client.GetFromJsonAsync<List<CategoryDto>>("/api/categories"))!;

    public static async Task<int> CreateSupplierAsync(this TestUser user, string name = "Test Supplier", string? taxId = "123456782")
    {
        var response = await user.Client.PostAsJsonAsync("/api/suppliers",
            new SaveSupplierRequest { Name = name, TaxId = taxId });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<SupplierDto>())!.Id;
    }

    public static Task<HttpResponseMessage> SaveDraftAsync(this TestUser user, ExtractedData draft) =>
        user.Client.PostAsJsonAsync("/api/ocr/validate", draft);

    /// <summary>
    /// Fills a draft the way a user does on the review screen: picks a supplier and a category for every line.
    /// </summary>
    public static async Task<ExtractedData> PrepareDraftAsync(this TestUser user, int documentId, int supplierId)
    {
        var draft = await user.WaitForDraftAsync(documentId);
        var categoryId = (await user.GetCategoriesAsync()).First().Id;

        draft.SupplierId = supplierId;
        draft.Items.ForEach(i => i.CategoryId = categoryId);
        return draft;
    }

    /// <summary>Full upload → extraction → review → save flow. Returns the new invoice id.</summary>
    public static async Task<int> CreateInvoiceAsync(this TestUser user, int supplierId, DateOnly? invoiceDate = null)
    {
        var documentId = await user.UploadAsync();
        var draft = await user.PrepareDraftAsync(documentId, supplierId);
        if (invoiceDate.HasValue)
            draft.InvoiceDate = invoiceDate;

        var response = await user.SaveDraftAsync(draft);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<ValidationResult>())!.InvoiceId!.Value;
    }

    /// <summary>Manual entry (<c>POST api/invoices</c>): saved as approved. Returns the new invoice's id.</summary>
    public static async Task<int> CreateManualInvoiceAsync(this TestUser user, SaveInvoiceRequest request)
    {
        var response = await user.Client.PostAsJsonAsync("/api/invoices", request);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<InvoiceDetailDto>())!.Id;
    }

    private sealed record UploadResponse(int UploadedDocumentId, string Status);
}
