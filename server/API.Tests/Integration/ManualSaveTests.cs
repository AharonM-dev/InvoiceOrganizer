using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using API.DTOs;
using API.DTOs.Periods;
using API.Entities;
using API.Services.Periods;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Mvc;

namespace API.Tests.Integration;

/// <summary>
/// Manual save (<c>POST</c> and <c>PUT api/invoices</c>): the supplier is chosen, matched or created (Q-09), lines and
/// category are optional (D-29), and the response carries the field sources.
/// </summary>
public class ManualSaveTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    // A past month, so it is over whatever day the tests run.
    private static readonly DateOnly March = new(2025, 3, 1);

    private static SaveInvoiceRequest Request(int? supplierId = null, string? name = null, string? taxId = null) => new()
    {
        SupplierId = supplierId,
        SupplierName = name,
        SupplierTaxId = taxId,
        InvoiceNumber = $"MAN-{Guid.NewGuid():N}"[..12],
        InvoiceDate = March.AddDays(4),
        Subtotal = 100m,
        VatAmount = 18m,
        Total = 118m,
        Items = [new() { Name = "Line", UnitPrice = 100m, Quantity = 1m }],
    };

    private static async Task<List<SupplierDto>> SuppliersAsync(TestUser user) =>
        (await user.Client.GetFromJsonAsync<List<SupplierDto>>("/api/suppliers"))!;

    private static async Task<InvoiceDetailDto> CreatedAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<InvoiceDetailDto>())!;
    }

    private static async Task<(ValidationProblemDetails Problem, string? Code)> BadRequestAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        var code = JsonDocument.Parse(body).RootElement.TryGetProperty("code", out var c) ? c.GetString() : null;
        return (JsonSerializer.Deserialize<ValidationProblemDetails>(body, JsonSerializerOptions.Web)!, code);
    }

    [Fact]
    public async Task With_no_supplier_id_a_new_name_creates_the_supplier_with_its_tax_id()
    {
        var user = await factory.RegisterUserAsync("manual");

        var invoice = await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices",
            Request(name: "  ספק ידני  ", taxId: "51-471 3288")));

        var supplier = Assert.Single(await SuppliersAsync(user));
        Assert.Equal(("ספק ידני", "514713288"), (supplier.Name, supplier.TaxId));
        Assert.Equal((supplier.Id, "ספק ידני"), (invoice.SupplierId, invoice.SupplierName));
    }

    [Fact]
    public async Task A_matching_tax_id_or_name_reuses_the_supplier()
    {
        var user = await factory.RegisterUserAsync("manual");
        var existing = await user.CreateSupplierAsync("Fuel Co", "123456782");

        var byTaxId = await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices",
            Request(name: "Another name", taxId: "12345678-2")));
        var byName = await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", Request(name: " Fuel Co ")));

        Assert.Equal((existing, existing), (byTaxId.SupplierId, byName.SupplierId));
        Assert.Single(await SuppliersAsync(user));
    }

    [Fact]
    public async Task No_supplier_id_and_no_name_is_a_400_with_its_code()
    {
        var user = await factory.RegisterUserAsync("manual");

        var (problem, code) = await BadRequestAsync(await user.Client.PostAsJsonAsync("/api/invoices", Request(taxId: "123456782")));

        Assert.Equal("supplier_name_missing", code);
        Assert.Contains("Supplier", problem.Errors.Keys);
        Assert.Empty(await SuppliersAsync(user));
    }

    [Fact]
    public async Task Another_users_supplier_is_a_400_with_its_code_and_creates_nothing()
    {
        var user = await factory.RegisterUserAsync("manual");
        var other = await factory.RegisterUserAsync("other");
        var foreign = await other.CreateSupplierAsync("Not yours");

        var (problem, code) = await BadRequestAsync(await user.Client.PostAsJsonAsync("/api/invoices",
            Request(supplierId: foreign, name: "Ignored")));

        Assert.Equal("supplier_not_found", code);
        Assert.Contains("Supplier", problem.Errors.Keys);
        Assert.Empty(await SuppliersAsync(user));
    }

    [Fact]
    public async Task Field_errors_create_no_supplier_and_come_back_with_a_supplier_error()
    {
        var user = await factory.RegisterUserAsync("manual");
        var request = Request(name: "ספק חדש");
        request.InvoiceNumber = " ";

        var (problem, code) = await BadRequestAsync(await user.Client.PostAsJsonAsync("/api/invoices", request));

        Assert.Null(code);
        Assert.Equal(["InvoiceNumber"], problem.Errors.Keys);
        Assert.Empty(await SuppliersAsync(user)); // the new supplier is written only with its invoice

        // Both wrong: one 400 with both fields, and the supplier's code.
        request.SupplierName = null;
        (problem, code) = await BadRequestAsync(await user.Client.PostAsJsonAsync("/api/invoices", request));
        Assert.Equal("supplier_name_missing", code);
        Assert.Equal(["InvoiceNumber", "Supplier"], problem.Errors.Keys.Order());
    }

    [Fact]
    public async Task The_first_category_becomes_the_new_suppliers_default()
    {
        var user = await factory.RegisterUserAsync("manual");
        var categories = await user.GetCategoriesAsync();

        var first = Request(name: "ספק עם קטגוריה");
        first.CategoryId = categories[0].Id;
        var created = await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", first));
        var second = Request(supplierId: created.SupplierId);
        second.CategoryId = categories[1].Id;
        await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", second));

        // Later choices don't overwrite it.
        Assert.Equal(categories[0].Id, Assert.Single(await SuppliersAsync(user)).DefaultCategoryId);
    }

    [Fact]
    public async Task Put_with_a_supplier_id_behaves_as_before_and_with_a_name_creates_the_supplier()
    {
        var user = await factory.RegisterUserAsync("manual");
        var supplierId = await user.CreateSupplierAsync();
        var otherId = await user.CreateSupplierAsync("Second", taxId: null);
        var invoice = await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", Request(supplierId)));

        var put = await user.Client.PutAsJsonAsync($"/api/invoices/{invoice.Id}", Request(otherId));
        put.EnsureSuccessStatusCode();
        Assert.Equal(otherId, (await put.Content.ReadFromJsonAsync<InvoiceDetailDto>())!.SupplierId);
        Assert.Equal(2, (await SuppliersAsync(user)).Count);

        put = await user.Client.PutAsJsonAsync($"/api/invoices/{invoice.Id}", Request(name: "Third"));
        put.EnsureSuccessStatusCode();
        var edited = (await put.Content.ReadFromJsonAsync<InvoiceDetailDto>())!;
        Assert.Equal("Third", edited.SupplierName);
        Assert.Contains(await SuppliersAsync(user), s => s.Id == edited.SupplierId && s.Name == "Third");
    }

    [Fact]
    public async Task The_save_responses_carry_the_field_sources_as_reading_the_invoice_does()
    {
        var user = await factory.RegisterUserAsync("manual");
        var supplierId = await user.CreateSupplierAsync();

        var manual = await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", Request(supplierId)));
        Assert.Null(manual.FieldSources); // hand-entered: nothing to compare with

        var uploadedId = await user.CreateInvoiceAsync(supplierId);
        var read = (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{uploadedId}"))!;
        var edit = Request(supplierId);
        edit.InvoiceNumber = read.InvoiceNumber;
        edit.InvoiceDate = read.InvoiceDate;
        var put = await user.Client.PutAsJsonAsync($"/api/invoices/{uploadedId}", edit);
        put.EnsureSuccessStatusCode();
        var saved = (await put.Content.ReadFromJsonAsync<InvoiceDetailDto>())!;

        Assert.NotNull(saved.FieldSources);
        var reread = (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{uploadedId}"))!;
        Assert.Equal(JsonSerializer.Serialize(reread.FieldSources), JsonSerializer.Serialize(saved.FieldSources));
    }

    [Fact]
    public async Task An_invoice_with_no_lines_needs_its_document_total()
    {
        var user = await factory.RegisterUserAsync("manual");
        var supplierId = await user.CreateSupplierAsync();

        var withTotal = Request(supplierId);
        withTotal.Items = [];
        (withTotal.Subtotal, withTotal.VatAmount) = (null, null);
        await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", withTotal));

        var withParts = Request(supplierId);
        withParts.Items = [];
        withParts.Total = null;
        await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", withParts));

        var subtotalOnly = Request(supplierId);
        subtotalOnly.Items = [];
        (subtotalOnly.VatAmount, subtotalOnly.Total) = (null, null);
        var (problem, _) = await BadRequestAsync(await user.Client.PostAsJsonAsync("/api/invoices", subtotalOnly));
        Assert.Equal(["Total"], problem.Errors.Keys);

        Assert.Equal(2, (await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices"))!.Count);
    }

    [Fact]
    public async Task A_line_with_no_name_is_still_refused()
    {
        var user = await factory.RegisterUserAsync("manual");
        var request = Request(await user.CreateSupplierAsync());
        request.Items[0].Name = "";

        var (problem, _) = await BadRequestAsync(await user.Client.PostAsJsonAsync("/api/invoices", request));

        Assert.Equal(["Items"], problem.Errors.Keys);
    }

    [Fact]
    public async Task Uncategorised_and_line_free_invoices_count_in_the_period_by_their_printed_totals()
    {
        var user = await factory.RegisterUserAsync("manual");
        var supplierId = await user.CreateSupplierAsync();

        // A line with no category, and no invoice category.
        await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", Request(supplierId)));
        // No lines: its total is the printed Total (D-2 chain), then Subtotal + VAT.
        var totalOnly = Request(supplierId);
        totalOnly.Items = [];
        (totalOnly.Subtotal, totalOnly.VatAmount, totalOnly.Total) = (null, null, 500m);
        await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", totalOnly));
        var partsOnly = Request(supplierId);
        partsOnly.Items = [];
        (partsOnly.Subtotal, partsOnly.VatAmount, partsOnly.Total) = (200m, 36m, null);
        await CreatedAsync(await user.Client.PostAsJsonAsync("/api/invoices", partsOnly));

        var summary = (await user.Client.GetFromJsonAsync<PeriodSummaryDto>($"/api/periods/{March:yyyy-MM-dd}/summary"))!;

        Assert.Equal(118m + 500m + 236m, summary.Total);
        var share = Assert.Single(summary.Categories);
        Assert.Equal((CategoryShareKind.Uncategorized, (int?)null, 854m), (share.Kind, share.CategoryId, share.Amount));
    }
}
