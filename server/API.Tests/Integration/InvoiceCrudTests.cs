using System.Net;
using System.Net.Http.Json;
using API.DTOs;
using API.DTOs.Periods;
using API.Entities;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Mvc;

namespace API.Tests.Integration;

/// <summary>Manual entry (POST api/invoices) and editing (PUT api/invoices/{id}).</summary>
public class InvoiceCrudTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static SaveInvoiceRequest ManualInvoice(int supplierId, int categoryId) => new()
    {
        SupplierId = supplierId,
        InvoiceNumber = "  2026-0457  ",
        InvoiceDate = new DateOnly(2026, 11, 3),
        DocumentType = DocumentType.TaxInvoice,
        Subtotal = 130m,
        VatAmount = 23.40m,
        Total = 153.40m,
        AllocationNumber = "123456789",
        DueDate = new DateOnly(2026, 12, 3),
        Items =
        [
            new() { Name = "Diesel, litres", UnitPrice = 8m, Quantity = 2.5m, CategoryId = categoryId },
            new() { Name = "Car wash", UnitPrice = 110m, Quantity = 1m, CategoryId = categoryId },
        ],
    };

    [Fact]
    public async Task Manual_entry_creates_an_approved_invoice_without_a_file()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;

        var response = await user.Client.PostAsJsonAsync("/api/invoices", ManualInvoice(supplierId, categoryId));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = (await response.Content.ReadFromJsonAsync<InvoiceDetailDto>())!;
        Assert.Equal($"/api/Invoices/{created.Id}", response.Headers.Location!.AbsolutePath);

        var invoice = (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{created.Id}"))!;
        Assert.Equal("2026-0457", invoice.InvoiceNumber);
        Assert.Equal(InvoiceStatus.Approved, invoice.Status);
        Assert.Equal(DocumentType.TaxInvoice, invoice.DocumentType);
        Assert.Equal(130m, invoice.ItemsTotal); // 8 × 2.5 + 110 × 1: decimal quantities are kept
        Assert.Equal((130m, 23.40m, 153.40m), (invoice.Subtotal, invoice.VatAmount, invoice.Total));
        Assert.Equal("ILS", invoice.Currency);
        Assert.Equal("123456789", invoice.AllocationNumber);
        Assert.Equal(new DateOnly(2026, 12, 3), invoice.DueDate);
        Assert.False(invoice.IsPaid);
        Assert.False(invoice.HasFile);
        Assert.Null(invoice.UploadedDocumentId);
        Assert.Equal([2.5m, 1m], invoice.Items.Select(i => i.Quantity));

        var listed = Assert.Single((await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices"))!);
        Assert.Equal((130m, (decimal?)153.40m), (listed.ItemsTotal, listed.Total));
    }

    [Fact]
    public async Task The_period_breakdown_uses_the_invoice_category_whatever_the_lines_say()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var categories = await user.GetCategoriesAsync();
        var (invoiceCategory, lineCategory) = (categories[0], categories[1]);

        var request = ManualInvoice(supplierId, lineCategory.Id);
        request.CategoryId = invoiceCategory.Id;
        request.Items[0].CategoryId = null; // a line may have no category when the invoice has one

        (await user.Client.PostAsJsonAsync("/api/invoices", request)).EnsureSuccessStatusCode();

        // The whole document total (153.40 including VAT) under the invoice's category; no split by line.
        var summary = (await user.Client.GetFromJsonAsync<PeriodSummaryDto>("/api/periods/2026-11-01/summary"))!;
        var row = Assert.Single(summary.Categories);
        Assert.Equal((invoiceCategory.Id, invoiceCategory.Name, 1, 153.40m), (row.CategoryId!.Value, row.CategoryName, row.InvoiceCount, row.Amount));

        // A category still used as an invoice's default cannot be deleted (user-owned categories only).
        var own = await user.Client.PostAsJsonAsync("/api/categories", new CreateCategoryRequest { Name = "Fuel (test)" });
        var ownId = (await own.Content.ReadFromJsonAsync<CategoryDto>())!.Id;
        var second = ManualInvoice(supplierId, lineCategory.Id);
        second.CategoryId = ownId;
        (await user.Client.PostAsJsonAsync("/api/invoices", second)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await user.Client.DeleteAsync($"/api/categories/{ownId}")).StatusCode);
    }

    [Fact]
    public async Task Invalid_manual_entry_returns_field_errors_and_saves_nothing()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();

        var request = new SaveInvoiceRequest
        {
            SupplierId = null,
            InvoiceNumber = " ",
            InvoiceDate = null,
            Currency = "shekel",
            Items = [new() { Name = "No category", UnitPrice = 10m, Quantity = 0m }],
        };
        var response = await user.Client.PostAsJsonAsync("/api/invoices", request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = (await response.Content.ReadFromJsonAsync<ValidationProblemDetails>())!;
        Assert.Superset(new HashSet<string> { "Supplier", "InvoiceNumber", "InvoiceDate", "Currency", "Items" },
            problem.Errors.Keys.ToHashSet());

        // A line still needs a name (lines and category are optional since D-29, a nameless line is not).
        request = ManualInvoice(supplierId, categoryId: 0);
        request.Items.ForEach(i => i.CategoryId = null);
        request.Items[0].Name = " ";
        response = await user.Client.PostAsJsonAsync("/api/invoices", request);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("Items", (await response.Content.ReadFromJsonAsync<ValidationProblemDetails>())!.Errors.Keys);

        Assert.Empty((await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices"))!);
    }

    [Fact]
    public async Task Editing_replaces_the_lines_and_keeps_the_status_and_file()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var otherSupplierId = await user.CreateSupplierAsync("Second supplier", taxId: null);
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        var invoiceId = await user.CreateInvoiceAsync(supplierId); // from an upload, so it has a file
        var before = (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{invoiceId}"))!;

        var edit = ManualInvoice(otherSupplierId, categoryId);
        edit.InvoiceNumber = "EDITED-1";
        edit.IsPaid = true;
        edit.Items = [new() { Name = "Single line", UnitPrice = 12.5m, Quantity = 4m, CategoryId = categoryId }];
        var response = await user.Client.PutAsJsonAsync($"/api/invoices/{invoiceId}", edit);

        response.EnsureSuccessStatusCode();
        var after = (await response.Content.ReadFromJsonAsync<InvoiceDetailDto>())!;
        Assert.Equal("EDITED-1", after.InvoiceNumber);
        Assert.Equal(otherSupplierId, after.SupplierId);
        Assert.True(after.IsPaid);
        Assert.Equal(50m, after.ItemsTotal);
        var line = Assert.Single(after.Items);
        Assert.Equal("Single line", line.Name);
        Assert.DoesNotContain(line.Id, before.Items.Select(i => i.Id));

        Assert.Equal(InvoiceStatus.Approved, after.Status);
        Assert.True(after.HasFile);
        Assert.Equal(before.UploadedDocumentId, after.UploadedDocumentId);
        Assert.Equal(HttpStatusCode.OK, (await user.Client.GetAsync($"/api/documents/by-invoice/{invoiceId}/file")).StatusCode);
    }

    [Fact]
    public async Task Another_users_invoice_cannot_be_read_or_edited()
    {
        var owner = await factory.RegisterUserAsync("owner");
        var intruder = await factory.RegisterUserAsync("intruder");
        var categoryId = (await owner.GetCategoriesAsync()).First().Id;
        var ownerSupplierId = await owner.CreateSupplierAsync();
        var created = await owner.Client.PostAsJsonAsync("/api/invoices", ManualInvoice(ownerSupplierId, categoryId));
        var invoiceId = (await created.Content.ReadFromJsonAsync<InvoiceDetailDto>())!.Id;

        var intruderSupplierId = await intruder.CreateSupplierAsync();
        var intruderCategoryId = (await intruder.GetCategoriesAsync()).First().Id;

        Assert.Equal(HttpStatusCode.NotFound, (await intruder.Client.GetAsync($"/api/invoices/{invoiceId}")).StatusCode);
        var put = await intruder.Client.PutAsJsonAsync($"/api/invoices/{invoiceId}",
            ManualInvoice(intruderSupplierId, intruderCategoryId));
        Assert.Equal(HttpStatusCode.NotFound, put.StatusCode);

        // The owner cannot point an invoice at someone else's supplier or category either.
        var foreignSupplier = await owner.Client.PutAsJsonAsync($"/api/invoices/{invoiceId}",
            ManualInvoice(intruderSupplierId, categoryId));
        Assert.Equal(HttpStatusCode.BadRequest, foreignSupplier.StatusCode);
        Assert.Contains("Supplier", (await foreignSupplier.Content.ReadFromJsonAsync<ValidationProblemDetails>())!.Errors.Keys);

        var foreignCategory = ManualInvoice(ownerSupplierId, categoryId);
        foreignCategory.CategoryId = intruderCategoryId;
        Assert.Equal(HttpStatusCode.BadRequest,
            (await owner.Client.PutAsJsonAsync($"/api/invoices/{invoiceId}", foreignCategory)).StatusCode);

        var unchanged = (await owner.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{invoiceId}"))!;
        Assert.Equal("2026-0457", unchanged.InvoiceNumber);
    }
}
