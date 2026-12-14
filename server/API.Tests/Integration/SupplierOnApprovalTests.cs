using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using API.DTOs;
using API.DTOs.Ocr;
using API.Services;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Mvc;

namespace API.Tests.Integration;

/// <summary>
/// The supplier on approval (spec §5.3, Q-09): matched by tax id, then by name, or created from the
/// extracted details; the invoice category defaults from the supplier and the first choice is saved to it.
/// </summary>
public class SupplierOnApprovalTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task A_new_users_first_save_creates_the_supplier_from_the_extracted_details()
    {
        var user = await factory.RegisterUserAsync();
        Assert.Empty(await GetSuppliersAsync(user));

        var draft = await ExtractedDraftAsync(user, name: "  ספק חדש בע״מ ", taxId: "51-234 567");

        var response = await user.SaveDraftAsync(draft);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var supplier = Assert.Single(await GetSuppliersAsync(user));
        Assert.Equal("ספק חדש בע״מ", supplier.Name);
        Assert.Equal("051234567", supplier.TaxId);
        Assert.Null(supplier.DefaultCategoryId); // a new supplier's category is empty and not required

        var invoice = await GetSavedInvoiceAsync(user, response);
        Assert.Equal(supplier.Id, invoice.SupplierId);
    }

    [Fact]
    public async Task A_supplier_is_matched_by_tax_id_before_name()
    {
        var user = await factory.RegisterUserAsync();
        var byTaxId = await user.CreateSupplierAsync("שם אחר לגמרי", taxId: "051234567");
        await user.CreateSupplierAsync("ספק לפי שם", taxId: null);

        // Same tax id written differently, and a name that belongs to the other supplier.
        var draft = await ExtractedDraftAsync(user, name: "ספק לפי שם", taxId: "51-234567");

        var invoice = await GetSavedInvoiceAsync(user, await user.SaveDraftAsync(draft));

        Assert.Equal(byTaxId, invoice.SupplierId);
        Assert.Equal(2, (await GetSuppliersAsync(user)).Count);
    }

    [Fact]
    public async Task A_supplier_is_matched_by_name_when_the_tax_id_does_not_match()
    {
        var user = await factory.RegisterUserAsync();
        var byName = await user.CreateSupplierAsync("ספק לפי שם", taxId: null);

        var draft = await ExtractedDraftAsync(user, name: " ספק לפי שם ", taxId: "123456782");

        var invoice = await GetSavedInvoiceAsync(user, await user.SaveDraftAsync(draft));

        Assert.Equal(byName, invoice.SupplierId);
        Assert.Single(await GetSuppliersAsync(user));
    }

    [Fact]
    public async Task A_created_supplier_is_matched_on_the_next_save()
    {
        var user = await factory.RegisterUserAsync();

        var first = await GetSavedInvoiceAsync(user,
            await user.SaveDraftAsync(await ExtractedDraftAsync(user, "ספק חוזר", "123456782")));
        var second = await GetSavedInvoiceAsync(user,
            await user.SaveDraftAsync(await ExtractedDraftAsync(user, "ספק חוזר", "123456782")));

        Assert.Equal(first.SupplierId, second.SupplierId);
        Assert.Single(await GetSuppliersAsync(user));
    }

    [Fact]
    public async Task The_first_category_saved_becomes_the_suppliers_default_and_is_not_overwritten()
    {
        var user = await factory.RegisterUserAsync();
        var categories = await user.GetCategoriesAsync();
        var (firstChoice, laterChoice) = (categories[0].Id, categories[1].Id);

        var first = await ExtractedDraftAsync(user, "ספק עם קטגוריה", "123456782");
        first.CategoryId = firstChoice;
        (await user.SaveDraftAsync(first)).EnsureSuccessStatusCode();

        var supplier = Assert.Single(await GetSuppliersAsync(user));
        Assert.Equal(firstChoice, supplier.DefaultCategoryId);

        var later = await ExtractedDraftAsync(user, "ספק עם קטגוריה", "123456782");
        later.CategoryId = laterChoice;
        (await user.SaveDraftAsync(later)).EnsureSuccessStatusCode();

        Assert.Equal(firstChoice, Assert.Single(await GetSuppliersAsync(user)).DefaultCategoryId);
    }

    [Fact]
    public async Task The_draft_category_defaults_from_the_matched_supplier()
    {
        var user = await factory.RegisterUserAsync();
        var categoryId = (await user.GetCategoriesAsync())[1].Id;

        var documentId = await user.UploadAsync();
        var extracted = await user.WaitForDraftAsync(documentId);
        Assert.Null(extracted.SupplierId);
        Assert.Null(extracted.CategoryId);

        // A supplier with a default, matching the document's tax id.
        var response = await user.Client.PostAsJsonAsync("/api/suppliers", new SaveSupplierRequest
        {
            Name = "ספק עם ברירת מחדל",
            TaxId = extracted.SupplierTaxId,
            DefaultCategoryId = categoryId,
        });
        var supplierId = (await response.Content.ReadFromJsonAsync<SupplierDto>())!.Id;

        var draft = await user.WaitForDraftAsync(documentId);

        Assert.Equal(supplierId, draft.SupplierId);
        Assert.Equal(categoryId, draft.CategoryId);
    }

    [Fact]
    public async Task Another_users_supplier_is_never_matched_or_used()
    {
        var user = await factory.RegisterUserAsync();
        var other = await factory.RegisterUserAsync("other");
        var response = await other.Client.PostAsJsonAsync("/api/suppliers", new SaveSupplierRequest
        {
            Name = "ספק משותף",
            TaxId = "123456782",
            DefaultCategoryId = (await other.GetCategoriesAsync())[1].Id,
        });
        var othersSupplierId = (await response.Content.ReadFromJsonAsync<SupplierDto>())!.Id;

        var draft = await ExtractedDraftAsync(user, "ספק משותף", "123456782");

        var invoice = await GetSavedInvoiceAsync(user, await user.SaveDraftAsync(draft));

        // The user got a supplier of their own; the other user's supplier is untouched.
        var own = Assert.Single(await GetSuppliersAsync(user));
        Assert.Equal(own.Id, invoice.SupplierId);
        Assert.NotEqual(othersSupplierId, own.Id);
        Assert.Null(own.DefaultCategoryId);
        Assert.Single(await GetSuppliersAsync(other));
    }

    [Fact]
    public async Task The_draft_never_preselects_another_users_supplier()
    {
        var user = await factory.RegisterUserAsync();
        var other = await factory.RegisterUserAsync("other");

        var documentId = await user.UploadAsync();
        var extracted = await user.WaitForDraftAsync(documentId);
        await other.CreateSupplierAsync(extracted.SupplierName!, extracted.SupplierTaxId);

        var draft = await user.WaitForDraftAsync(documentId);

        Assert.Null(draft.SupplierId);
        Assert.Null(draft.CategoryId);
    }

    [Fact]
    public async Task Another_users_supplier_id_returns_a_supplier_not_found_code()
    {
        var user = await factory.RegisterUserAsync();
        var other = await factory.RegisterUserAsync("other");
        var foreignSupplierId = await other.CreateSupplierAsync("ספק של מישהו אחר");

        var draft = await ExtractedDraftAsync(user, "ספק של מישהו אחר", "123456782");
        draft.SupplierId = foreignSupplierId;

        var response = await user.SaveDraftAsync(draft);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        Assert.Contains("Supplier", problem!.Errors.Keys);
        Assert.Equal(SupplierResolver.NotFoundCode, ((JsonElement)problem.Extensions["code"]!).GetString());
        Assert.Empty(await GetSuppliersAsync(user)); // no fall back to matching or creating
    }

    [Fact]
    public async Task Without_a_supplier_name_nothing_is_created_and_a_code_is_returned()
    {
        var user = await factory.RegisterUserAsync();
        var draft = await ExtractedDraftAsync(user, name: " ", taxId: "123456782");

        var response = await user.SaveDraftAsync(draft);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
        Assert.Contains("Supplier", problem!.Errors.Keys);
        Assert.Equal(SupplierResolver.NameMissingCode, ((JsonElement)problem.Extensions["code"]!).GetString());
        Assert.Empty(await GetSuppliersAsync(user));
    }

    /// <summary>
    /// A draft as the review screen posts it when no supplier was picked: the extracted supplier details,
    /// no supplier id, and a category on every line.
    /// </summary>
    private static async Task<ExtractedData> ExtractedDraftAsync(TestUser user, string? name, string? taxId)
    {
        var documentId = await user.UploadAsync();
        var draft = await user.WaitForDraftAsync(documentId);
        var categoryId = (await user.GetCategoriesAsync()).First().Id;

        draft.SupplierId = null;
        draft.SupplierName = name;
        draft.SupplierTaxId = taxId;
        draft.Items.ForEach(i => i.CategoryId = categoryId);
        return draft;
    }

    private static async Task<List<SupplierDto>> GetSuppliersAsync(TestUser user) =>
        (await user.Client.GetFromJsonAsync<List<SupplierDto>>("/api/suppliers"))!;

    private static async Task<InvoiceDetailDto> GetSavedInvoiceAsync(TestUser user, HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var invoiceId = (await response.Content.ReadFromJsonAsync<ValidationResult>())!.InvoiceId;
        return (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{invoiceId}"))!;
    }
}
