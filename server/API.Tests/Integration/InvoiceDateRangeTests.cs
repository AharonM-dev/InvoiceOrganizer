using System.Net.Http.Json;
using API.DTOs;
using API.Tests.Infrastructure;

namespace API.Tests.Integration;

/// <summary>Date-range contract: both <c>from</c> and <c>to</c> are inclusive on every endpoint.</summary>
public class InvoiceDateRangeTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly DateOnly First = new(2026, 3, 1);
    private static readonly DateOnly Last = new(2026, 3, 31);

    [Fact]
    public async Task List_and_search_include_invoices_dated_on_both_bounds()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();

        await user.CreateInvoiceAsync(supplierId, First.AddDays(-1)); // outside, the day before
        await user.CreateInvoiceAsync(supplierId, First);              // on the lower bound
        await user.CreateInvoiceAsync(supplierId, Last);               // on the upper bound
        await user.CreateInvoiceAsync(supplierId, Last.AddDays(1));    // outside, the day after

        var list = (await user.Client.GetFromJsonAsync<List<InvoiceListDto>>(
            $"/api/invoices?fromDate={First:yyyy-MM-dd}&toDate={Last:yyyy-MM-dd}"))!;
        Assert.Equal([Last, First], list.Select(i => i.InvoiceDate));

        var search = await user.Client.GetFromJsonAsync<InvoiceSearchResultDto>(
            $"/api/invoices/search?from={First:yyyy-MM-dd}&to={Last:yyyy-MM-dd}");
        Assert.Equal([Last, First], search!.Items.Select(i => i.InvoiceDate));
    }

    [Fact]
    public async Task A_single_day_range_includes_that_day()
    {
        var user = await factory.RegisterUserAsync();
        var supplierId = await user.CreateSupplierAsync();
        await user.CreateInvoiceAsync(supplierId, Last);

        var list = await user.Client.GetFromJsonAsync<List<InvoiceListDto>>(
            $"/api/invoices?fromDate={Last:yyyy-MM-dd}&toDate={Last:yyyy-MM-dd}");

        Assert.Single(list!);
    }
}
