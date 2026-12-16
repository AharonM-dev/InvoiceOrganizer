using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using API.DTOs;
using API.Entities;
using API.Services.Extraction;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Mvc;

namespace API.Tests.Integration;

/// <summary>Supplier tax ids (string, 9 digits with leading zeros), dealer type, default category and editing.</summary>
public class SupplierTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Tax_id_is_normalized_to_nine_digits_and_kept_unique_per_user()
    {
        var user = await factory.RegisterUserAsync();

        var created = await user.Client.PostAsJsonAsync("/api/suppliers",
            new SaveSupplierRequest { Name = "Leading Zero Ltd", TaxId = "1234-5678" });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var supplier = (await created.Content.ReadFromJsonAsync<SupplierDto>())!;
        Assert.Equal("012345678", supplier.TaxId);

        // The same number written differently is still a duplicate; the 409 names the existing supplier.
        var duplicate = await user.Client.PostAsJsonAsync("/api/suppliers",
            new SaveSupplierRequest { Name = "Again", TaxId = "012345678" });
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        Assert.Contains("Leading Zero Ltd", await duplicate.Content.ReadAsStringAsync());

        var invalid = await user.Client.PostAsJsonAsync("/api/suppliers",
            new SaveSupplierRequest { Name = "Too long", TaxId = "1234567890" });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("TaxId", (await invalid.Content.ReadFromJsonAsync<ValidationProblemDetails>())!.Errors.Keys);

        // No tax id at all is allowed (and never a duplicate).
        Assert.Equal(HttpStatusCode.Created,
            (await user.Client.PostAsJsonAsync("/api/suppliers", new SaveSupplierRequest { Name = "No id 1" })).StatusCode);
        Assert.Equal(HttpStatusCode.Created,
            (await user.Client.PostAsJsonAsync("/api/suppliers", new SaveSupplierRequest { Name = "No id 2" })).StatusCode);
    }

    [Fact]
    public async Task Suppliers_have_no_dealer_type_and_a_stray_one_is_ignored()
    {
        var user = await factory.RegisterUserAsync();

        // An older client may still send `dealerType` (G4-04): model binding ignores the unknown field.
        var created = await user.Client.PostAsJsonAsync("/api/suppliers", new { name = "Stray Ltd", dealerType = "Company" });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        var json = await user.Client.GetStringAsync("/api/suppliers");
        Assert.Contains("Stray Ltd", json);
        Assert.DoesNotContain("dealerType", json, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Supplier_can_be_edited_and_its_default_category_must_be_the_users()
    {
        var user = await factory.RegisterUserAsync();
        var other = await factory.RegisterUserAsync("other");
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        var foreignCategoryId = (await other.GetCategoriesAsync()).First().Id;
        var supplierId = await user.CreateSupplierAsync("Before", "123456782");
        await user.CreateSupplierAsync("Taken", "999999998");

        var update = new SaveSupplierRequest
        {
            Name = "After", TaxId = "123456782", DefaultCategoryId = categoryId,
        };
        var response = await user.Client.PutAsJsonAsync($"/api/suppliers/{supplierId}", update);
        response.EnsureSuccessStatusCode();
        var updated = (await response.Content.ReadFromJsonAsync<SupplierDto>())!;
        Assert.Equal(("After", (int?)categoryId), (updated.Name, updated.DefaultCategoryId));

        update.TaxId = "999999998"; // belongs to another supplier of the same user
        Assert.Equal(HttpStatusCode.Conflict,
            (await user.Client.PutAsJsonAsync($"/api/suppliers/{supplierId}", update)).StatusCode);

        update.TaxId = "123456782";
        update.DefaultCategoryId = foreignCategoryId;
        Assert.Equal(HttpStatusCode.BadRequest,
            (await user.Client.PutAsJsonAsync($"/api/suppliers/{supplierId}", update)).StatusCode);

        Assert.Equal(HttpStatusCode.NotFound,
            (await other.Client.PutAsJsonAsync($"/api/suppliers/{supplierId}", new SaveSupplierRequest { Name = "x" })).StatusCode);
    }

    [Fact]
    public async Task Draft_is_matched_to_a_supplier_by_tax_id()
    {
        var user = await factory.RegisterUserAsync();
        // The Fake "clean" scenario prints tax id 999999998; the name differs on purpose.
        var supplierId = await user.CreateSupplierAsync("Stored under another name", "999999998");

        // A file the Fake extractor maps to its "clean" scenario, so the test never depends on a random hash.
        byte[] bytes;
        var n = 0;
        do bytes = Encoding.UTF8.GetBytes($"fake document {n++}");
        while (FakeInvoiceExtractor.ScenarioFor(bytes) != FakeScenario.Clean);

        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        form.Add(file, "file", "invoice.png");
        var upload = await user.Client.PostAsync("/api/upload", form);
        upload.EnsureSuccessStatusCode();
        var documentId = (await upload.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("uploadedDocumentId").GetInt32();

        var draft = await user.WaitForDraftAsync(documentId);
        Assert.Equal("999999998", draft.SupplierTaxId);
        Assert.Equal(supplierId, draft.SupplierId);
    }
}
