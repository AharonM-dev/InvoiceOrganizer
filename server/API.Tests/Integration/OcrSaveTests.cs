using System.Net;
using System.Net.Http.Json;
using API.DTOs;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Mvc;

namespace API.Tests.Integration;

/// <summary>Saving a reviewed draft (POST api/ocr/validate).</summary>
public class OcrSaveTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Saving_the_same_document_twice_returns_409()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var documentId = await user.UploadAsync();
        var draft = await user.PrepareDraftAsync(documentId, supplierId);

        var first = await user.SaveDraftAsync(draft);
        var second = await user.SaveDraftAsync(draft);

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Single(await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices") ?? []);
    }

    [Fact]
    public async Task Saved_total_is_unit_price_times_quantity()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var documentId = await user.UploadAsync();
        var draft = await user.PrepareDraftAsync(documentId, supplierId);
        draft.Items[0].Quantity += 1; // a correction made on the review screen

        var response = await user.SaveDraftAsync(draft);
        response.EnsureSuccessStatusCode();

        var invoice = (await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices"))!.Single();
        Assert.Equal(draft.Items.Sum(i => i.UnitPrice * i.Quantity), invoice.Total);
    }

    [Fact]
    public async Task Another_users_category_is_rejected()
    {
        var user = await factory.RegisterUserAsync();
        var other = await factory.RegisterUserAsync("other");
        var foreignCategoryId = (await other.GetCategoriesAsync()).First().Id;

        var supplierId = await user.CreateSupplierAsync();
        var documentId = await user.UploadAsync();
        var draft = await user.PrepareDraftAsync(documentId, supplierId);
        draft.Items[0].CategoryId = foreignCategoryId;

        var response = await user.SaveDraftAsync(draft);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        Assert.Contains("Items", problem!.Errors.Keys);

        // Nothing was saved, and the draft can still be fixed and saved.
        Assert.Empty(await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices") ?? []);
        Assert.Equal(HttpStatusCode.OK, (await user.Client.GetAsync($"/api/ocr/draft/{documentId}")).StatusCode);
    }

    [Fact]
    public async Task Another_users_supplier_is_rejected()
    {
        var user = await factory.RegisterUserAsync();
        var other = await factory.RegisterUserAsync("other");
        var foreignSupplierId = await other.CreateSupplierAsync("Someone else's supplier");

        var documentId = await user.UploadAsync();
        var draft = await user.PrepareDraftAsync(documentId, foreignSupplierId);

        var response = await user.SaveDraftAsync(draft);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        Assert.Contains("Supplier", problem!.Errors.Keys);
    }
}
