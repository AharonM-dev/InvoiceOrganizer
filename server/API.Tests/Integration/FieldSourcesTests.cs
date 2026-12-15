using System.Net;
using System.Net.Http.Json;
using API.DTOs;
using API.DTOs.Ocr;
using API.Entities;
using API.Services.Invoices;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary><c>GET api/invoices/{id}</c>: per field, from the document or edited (S-02 level b).</summary>
public class FieldSourcesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    /// <summary>
    /// Upload → extraction (Fake) → review → save. The supplier is left to be matched or created from the extracted
    /// details, as a user who changes nothing does; <paramref name="review"/> makes the user's edits.
    /// </summary>
    private static async Task<(int InvoiceId, int DocumentId)> SaveReviewedAsync(TestUser user, Action<ExtractedData>? review = null)
    {
        var documentId = await user.UploadAsync();
        var draft = await user.WaitForDraftAsync(documentId);
        draft.CategoryId = (await user.GetCategoriesAsync()).First().Id; // not extracted, so not marked
        review?.Invoke(draft);

        var response = await user.SaveDraftAsync(draft);
        response.EnsureSuccessStatusCode();
        return ((await response.Content.ReadFromJsonAsync<ValidationResult>())!.InvoiceId!.Value, documentId);
    }

    private static async Task<InvoiceDetailDto> GetAsync(TestUser user, int id) =>
        (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{id}"))!;

    [Fact]
    public async Task An_untouched_reviewed_invoice_is_from_the_document()
    {
        var user = await factory.RegisterUserAsync("sources");
        var (id, _) = await SaveReviewedAsync(user);

        var sources = (await GetAsync(user, id)).FieldSources!;

        Assert.Equal(
            [FieldSource.Document, FieldSource.Document, FieldSource.Document, FieldSource.Document,
             FieldSource.Document, FieldSource.Document, FieldSource.Document, FieldSource.Document],
            new[] { sources.Supplier, sources.InvoiceNumber, sources.InvoiceDate, sources.Subtotal,
                    sources.VatAmount, sources.Total, sources.Currency, sources.Items });
        // Not read by extraction today, and left empty.
        Assert.Equal((FieldSource.None, FieldSource.None, FieldSource.None), (sources.DocumentType, sources.AllocationNumber, sources.DueDate));
    }

    [Fact]
    public async Task Edits_and_values_added_in_review_are_marked_and_the_json_has_codes()
    {
        var user = await factory.RegisterUserAsync("sources");
        var chosenSupplier = await user.CreateSupplierAsync("ספק שנבחר", "123456782");
        var (id, _) = await SaveReviewedAsync(user, draft =>
        {
            draft.SupplierId = chosenSupplier;             // another supplier
            draft.Total = draft.Total!.Value + 10m;        // edited
            draft.AllocationNumber = "987654321";          // added where none was read
            draft.Items[0].Quantity += 1;                  // a line changed
        });

        var invoice = await GetAsync(user, id);
        var sources = invoice.FieldSources!;

        Assert.Equal((FieldSource.Edited, FieldSource.Edited, FieldSource.Edited, FieldSource.Edited),
            (sources.Supplier, sources.Total, sources.AllocationNumber, sources.Items));
        Assert.Equal((FieldSource.Document, FieldSource.Document), (sources.InvoiceNumber, sources.Subtotal));

        var json = await user.Client.GetStringAsync($"/api/invoices/{id}");
        Assert.Contains("\"total\":\"edited\"", json);
        Assert.Contains("\"invoiceNumber\":\"document\"", json);
        Assert.Contains("\"dueDate\":\"none\"", json);
    }

    [Fact]
    public async Task Editing_a_saved_invoice_later_marks_the_field()
    {
        var user = await factory.RegisterUserAsync("sources");
        var (id, _) = await SaveReviewedAsync(user);
        var saved = await GetAsync(user, id);

        var request = new SaveInvoiceRequest
        {
            SupplierId = saved.SupplierId, InvoiceNumber = "CHANGED-1", InvoiceDate = saved.InvoiceDate,
            DocumentType = saved.DocumentType, CategoryId = saved.CategoryId, Subtotal = saved.Subtotal,
            VatAmount = saved.VatAmount, Total = saved.Total, Currency = saved.Currency,
            Items = saved.Items.Select(i => new SaveInvoiceItemRequest { Name = i.Name, UnitPrice = i.UnitPrice, Quantity = i.Quantity }).ToList(),
        };
        (await user.Client.PutAsJsonAsync($"/api/invoices/{id}", request)).EnsureSuccessStatusCode();

        var sources = (await GetAsync(user, id)).FieldSources!;
        Assert.Equal((FieldSource.Edited, FieldSource.Document), (sources.InvoiceNumber, sources.Items));
    }

    [Fact]
    public async Task A_manual_invoice_has_no_map()
    {
        var user = await factory.RegisterUserAsync("sources");
        var supplierId = await user.CreateSupplierAsync();
        var id = await user.CreateManualInvoiceAsync(new SaveInvoiceRequest
        {
            SupplierId = supplierId, InvoiceNumber = "MAN-1", InvoiceDate = new DateOnly(2025, 3, 1),
            CategoryId = (await user.GetCategoriesAsync()).First().Id, Total = 50m,
            Items = [new() { Name = "Line", UnitPrice = 50m, Quantity = 1m }],
        });

        var invoice = await GetAsync(user, id);

        Assert.Null(invoice.UploadedDocumentId);
        Assert.Null(invoice.FieldSources);
    }

    [Theory]
    [InlineData("{ not json")]
    [InlineData("null")]
    [InlineData("")]
    public async Task An_unreadable_extraction_gives_no_map_and_no_error(string json)
    {
        var user = await factory.RegisterUserAsync("sources");
        var (id, documentId) = await SaveReviewedAsync(user);
        await factory.WithDbAsync(db => db.UploadedDocuments.Where(d => d.Id == documentId)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.ExtractedJson, json)));

        var response = await user.Client.GetAsync($"/api/invoices/{id}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Null((await response.Content.ReadFromJsonAsync<InvoiceDetailDto>())!.FieldSources);
    }

    [Theory]
    [InlineData("{\"Items\":null}")]
    [InlineData("{\"Items\":[null]}")]
    public async Task An_extraction_with_no_list_of_lines_still_gives_a_map(string json)
    {
        var user = await factory.RegisterUserAsync("sources");
        var (id, documentId) = await SaveReviewedAsync(user);
        await factory.WithDbAsync(db => db.UploadedDocuments.Where(d => d.Id == documentId)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.ExtractedJson, json)));

        var response = await user.Client.GetAsync($"/api/invoices/{id}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(FieldSource.Edited, (await response.Content.ReadFromJsonAsync<InvoiceDetailDto>())!.FieldSources!.Items);
    }

    [Fact]
    public async Task A_supplier_without_a_tax_id_picked_by_name_is_from_the_document()
    {
        var user = await factory.RegisterUserAsync("sources");
        // The user's own supplier, with the name the Fake extractor reads and no tax id.
        var documentId = await user.UploadAsync();
        var draft = await user.WaitForDraftAsync(documentId);
        await user.CreateSupplierAsync(draft.SupplierName!, taxId: null);
        draft = await user.WaitForDraftAsync(documentId); // now preselects that supplier by name
        Assert.NotNull(draft.SupplierId);
        draft.CategoryId = (await user.GetCategoriesAsync()).First().Id;

        var response = await user.SaveDraftAsync(draft);
        response.EnsureSuccessStatusCode();
        var id = (await response.Content.ReadFromJsonAsync<ValidationResult>())!.InvoiceId!.Value;

        Assert.Equal(FieldSource.Document, (await GetAsync(user, id)).FieldSources!.Supplier);
    }

    [Fact]
    public async Task Another_users_invoice_is_still_404()
    {
        var owner = await factory.RegisterUserAsync("owner");
        var (id, _) = await SaveReviewedAsync(owner);
        var intruder = await factory.RegisterUserAsync("intruder");

        Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.GetAsync($"/api/invoices/{id}")).StatusCode);
    }
}
