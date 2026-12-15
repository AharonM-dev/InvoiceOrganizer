using System.Linq.Expressions;
using System.Net.Http.Json;
using API.DTOs;
using API.Entities;
using API.Services.Invoices;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary>
/// Summed figures (spec §5.1): approved invoices only, the document total including VAT rather than
/// the lines, and the invoice's own category for the breakdown (spec §5.3).
/// </summary>
public class InvoiceSummaryTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly DateOnly Day = new(2026, 5, 12); // a Tuesday; its week starts on Sunday 10 May

    private static SaveInvoiceRequest Invoice(int supplierId, int categoryId, decimal? subtotal, decimal? vat, decimal? total,
        decimal linePrice = 100m) => new()
    {
        SupplierId = supplierId,
        InvoiceNumber = $"SUM-{Guid.NewGuid():N}"[..12],
        InvoiceDate = Day,
        DocumentType = DocumentType.TaxInvoice,
        CategoryId = categoryId,
        Subtotal = subtotal,
        VatAmount = vat,
        Total = total,
        Items = [new() { Name = "Line", UnitPrice = linePrice, Quantity = 1m }],
    };

    [Fact]
    public async Task Every_summary_counts_approved_invoices_at_their_document_total()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;

        // Lines 100 before VAT; the document says 118 including VAT.
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, 100m, 18m, 118m));
        // Not approved: must not count anywhere.
        var pendingId = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, 500m, 90m, 590m));
        await factory.WithDbAsync(db => db.Invoices.Where(i => i.Id == pendingId)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Status, InvoiceStatus.PendingReview)));

        var range = $"from={Day:yyyy-MM-dd}&to={Day:yyyy-MM-dd}";
        var byDay = Assert.Single((await user.Client.GetFromJsonAsync<List<DaySummaryDto>>($"/api/invoices/summary/by-day?{range}"))!);
        var byWeek = Assert.Single((await user.Client.GetFromJsonAsync<List<WeekSummaryDto>>($"/api/invoices/summary/by-week?{range}"))!);
        var byMonth = Assert.Single((await user.Client.GetFromJsonAsync<List<MonthSummaryDto>>("/api/invoices/summary/by-month?year=2026"))!);
        var byYear = Assert.Single((await user.Client.GetFromJsonAsync<List<YearSummaryDto>>($"/api/invoices/summary/by-year?{range}"))!);
        var bySupplier = Assert.Single((await user.Client.GetFromJsonAsync<List<SupplierSummaryDto>>("/api/invoices/summary/by-supplier?year=2026&month=5"))!);
        var byCategory = Assert.Single((await user.Client.GetFromJsonAsync<List<CategorySummaryDto>>($"/api/invoices/summary/by-category?{range}"))!);

        Assert.Equal(new DateOnly(2026, 5, 10), byWeek.WeekStart);
        Assert.All(new[] { byDay.Count, byWeek.Count, byMonth.Count, byYear.Count, bySupplier.Count, byCategory.Count },
            count => Assert.Equal(1, count));
        Assert.All(new[] { byDay.Total, byWeek.Total, byMonth.Total, byYear.Total, bySupplier.Total, byCategory.Total },
            total => Assert.Equal(118m, total));
    }

    [Fact]
    public async Task Invoices_without_a_document_total_fall_back_to_subtotal_plus_vat_then_to_the_lines()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;

        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, 200m, 36m, total: null));             // → 236
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, 300m, vat: null, total: null, 40m));  // → 40 (lines)
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, null, null, total: 50m, linePrice: 7m)); // → 50, no VAT

        var byDay = Assert.Single((await user.Client.GetFromJsonAsync<List<DaySummaryDto>>(
            $"/api/invoices/summary/by-day?from={Day:yyyy-MM-dd}&to={Day:yyyy-MM-dd}"))!);
        Assert.Equal((3, 326m), (byDay.Count, byDay.Total));
    }

    [Fact]
    public async Task The_list_and_detail_amount_is_the_document_total_with_the_same_fallbacks()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;

        var expected = new Dictionary<int, decimal>
        {
            [await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, 100m, 18m, 118m))] = 118m,             // total
            [await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, 200m, 36m, total: null))] = 236m,      // subtotal + VAT
            [await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, 300m, vat: null, total: null, 40m))] = 40m, // lines
        };

        var list = (await user.Client.GetFromJsonAsync<List<InvoiceListDto>>("/api/invoices"))!;
        Assert.Equal(expected, list.ToDictionary(i => i.Id, i => i.Amount));

        foreach (var (id, amount) in expected)
        {
            var detail = (await user.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{id}"))!;
            Assert.Equal(amount, detail.Amount);
        }
    }

    [Fact]
    public async Task An_invoice_without_vat_has_vat_zero_and_its_total_before_vat()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        var noVat = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, null, null, total: 50m, linePrice: 7m));
        var withVat = await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, 100m, 18m, 118m));

        // The same expressions the summaries use, run as SQL against the test database.
        Task<List<decimal>> Amounts(Expression<Func<Invoice, decimal>> amount) =>
            factory.WithDbAsync(db => db.Invoices.AsNoTracking()
                .Where(i => i.Id == noVat || i.Id == withVat).OrderBy(i => i.Id).Select(amount).ToListAsync());

        Assert.Equal([50m, 118m], await Amounts(InvoiceAmounts.Total));
        Assert.Equal([0m, 18m], await Amounts(InvoiceAmounts.Vat));
        Assert.Equal([50m, 100m], await Amounts(InvoiceAmounts.PreVat));
    }

    [Fact]
    public async Task The_category_breakdown_groups_invoices_by_their_own_category()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        var categories = await user.GetCategoriesAsync();
        var (invoiceCategory, lineCategory) = (categories[0], categories[1]);

        // Two lines in another category: the breakdown still uses the invoice's category, and counts invoices.
        var split = Invoice(supplierId, invoiceCategory.Id, 100m, 18m, 118m);
        split.Items =
        [
            new() { Name = "A", UnitPrice = 60m, Quantity = 1m, CategoryId = lineCategory.Id },
            new() { Name = "B", UnitPrice = 40m, Quantity = 1m, CategoryId = lineCategory.Id },
        ];
        await user.CreateManualInvoiceAsync(split);
        await user.CreateManualInvoiceAsync(Invoice(supplierId, invoiceCategory.Id, null, null, 20m, linePrice: 20m));

        // No invoice category (its line has one): one uncategorised group with a null category.
        var uncategorised = Invoice(supplierId, invoiceCategory.Id, null, null, 30m, linePrice: 30m);
        uncategorised.CategoryId = null;
        uncategorised.Items[0].CategoryId = lineCategory.Id;
        await user.CreateManualInvoiceAsync(uncategorised);

        var byCategory = (await user.Client.GetFromJsonAsync<List<CategorySummaryDto>>(
            "/api/invoices/summary/by-category?year=2026&month=5"))!;

        Assert.Equal(2, byCategory.Count);
        var main = byCategory[0]; // ordered by total, largest first
        Assert.Equal((invoiceCategory.Id, invoiceCategory.Name, 2, 138m), (main.CategoryId!.Value, main.CategoryName, main.Count, main.Total));
        var none = byCategory[1];
        Assert.Equal(((int?)null, (string?)null, 1, 30m), (none.CategoryId, none.CategoryName, none.Count, none.Total));
    }
}
