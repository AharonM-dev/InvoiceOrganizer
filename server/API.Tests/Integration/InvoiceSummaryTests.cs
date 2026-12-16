using System.Linq.Expressions;
using System.Net.Http.Json;
using API.DTOs;
using API.Entities;
using API.Services.Invoices;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary>
/// Summed figures (spec §5.1): approved invoices only, and the document total including VAT rather than
/// the lines. The period's own figures and breakdown are in <see cref="PeriodSummaryTests"/>.
/// </summary>
public class InvoiceSummaryTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly DateOnly Day = new(2026, 5, 12);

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

    /// <summary>The search's summary card over <see cref="Day"/>.</summary>
    private static async Task<InvoiceSearchSummaryDto> SummaryAsync(TestUser user) =>
        (await user.Client.GetFromJsonAsync<InvoiceSearchResultDto>(
            $"/api/invoices/search?from={Day:yyyy-MM-dd}&to={Day:yyyy-MM-dd}"))!.Summary;

    [Fact]
    public async Task The_summary_counts_approved_invoices_at_their_document_total()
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

        var summary = await SummaryAsync(user);
        Assert.Equal((1, 118m, 1), (summary.Count, summary.Total, summary.NotCounted));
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

        var summary = await SummaryAsync(user);
        Assert.Equal((3, 326m), (summary.Count, summary.Total));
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
}
