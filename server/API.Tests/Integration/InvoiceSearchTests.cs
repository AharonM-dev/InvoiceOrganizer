using System.Net;
using System.Net.Http.Json;
using API.DTOs;
using API.Entities;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary><c>GET api/invoices/search</c>: the archive's search, filters, "עוד 20" and one summary (spec §4.2).</summary>
public class InvoiceSearchTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly DateOnly March = new(2025, 3, 1);

    /// <summary>A user with one supplier and one category.</summary>
    private async Task<(TestUser User, int SupplierId, int CategoryId)> NewUserAsync(string supplierName = "Acme Office")
    {
        var user = await factory.RegisterUserAsync("search");
        var supplierId = await user.CreateSupplierAsync(supplierName, taxId: null);
        return (user, supplierId, (await user.GetCategoriesAsync()).First().Id);
    }

    /// <summary>
    /// An approved invoice with one line. Numbers default to letters only, so amount searches don't also match
    /// them as text. With no invoice category, the line gets <paramref name="lineCategoryId"/>.
    /// </summary>
    private static Task<int> AddAsync(TestUser user, int supplierId, int? categoryId, DateOnly date,
        decimal? total = 118m, decimal? subtotal = 100m, decimal? vat = 18m, string number = "INV-X",
        decimal linePrice = 100m, int? lineCategoryId = null) =>
        user.CreateManualInvoiceAsync(new SaveInvoiceRequest
        {
            SupplierId = supplierId,
            InvoiceNumber = number,
            InvoiceDate = date,
            CategoryId = categoryId,
            Subtotal = subtotal,
            VatAmount = vat,
            Total = total,
            Items = [new() { Name = "Line", UnitPrice = linePrice, Quantity = 1m, CategoryId = lineCategoryId }],
        });

    private static async Task<InvoiceSearchResultDto> SearchAsync(TestUser user, string query = "")
    {
        var response = await user.Client.GetAsync($"/api/invoices/search{query}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<InvoiceSearchResultDto>())!;
    }

    private static string Q(string text) => $"?q={Uri.EscapeDataString(text)}";

    private static int[] Ids(InvoiceSearchResultDto result) => result.Items.Select(i => i.Id).Order().ToArray();

    [Fact]
    public async Task Text_matches_the_supplier_name_or_the_number_in_any_latin_case()
    {
        var (user, acme, categoryId) = await NewUserAsync("Acme Office");
        var green = await user.CreateSupplierAsync("ספק ירוק בע״מ", taxId: null);
        var a = await AddAsync(user, acme, categoryId, March, number: "INV-A");
        var b = await AddAsync(user, green, categoryId, March, number: "ab-Q");
        var c = await AddAsync(user, acme, categoryId, March, number: "X-Q");

        Assert.Equal(new[] { a, c }, Ids(await SearchAsync(user, Q("ACME"))));
        Assert.Equal(new[] { b }, Ids(await SearchAsync(user, Q(" AB-q "))));
        Assert.Equal(new[] { b }, Ids(await SearchAsync(user, Q("ירוק"))));
        Assert.Empty((await SearchAsync(user, Q("nothing"))).Items);
    }

    [Fact]
    public async Task Accented_latin_names_match_in_any_case()
    {
        // The database's lower() is the Unicode one registered on each connection, and the term is folded the same
        // way in C# (T-14), so an accented capital meets its small letter.
        var (user, noir, categoryId) = await NewUserAsync("CAFÉ Noir");
        var cafe = await user.CreateSupplierAsync("Café", taxId: null);
        var hebrew = await user.CreateSupplierAsync("קפה שחור", taxId: null);
        var a = await AddAsync(user, noir, categoryId, March);
        var b = await AddAsync(user, cafe, categoryId, March, number: "ÉTÉ-2025");
        var c = await AddAsync(user, hebrew, categoryId, March, number: "קבלה-77");
        var (other, otherSupplier, otherCategory) = await NewUserAsync("CAFÉ Noir");
        await AddAsync(other, otherSupplier, otherCategory, March);

        Assert.Equal(new[] { a, b }, Ids(await SearchAsync(user, Q("CAFÉ"))));
        Assert.Equal(new[] { a, b }, Ids(await SearchAsync(user, Q("café"))));
        Assert.Equal(new[] { a }, Ids(await SearchAsync(user, Q("café NOIR"))));
        Assert.Equal(new[] { b }, Ids(await SearchAsync(user, Q("été-2025"))));
        Assert.Equal(new[] { b }, Ids(await SearchAsync(user, Q("2025"))));
        Assert.Equal(new[] { c }, Ids(await SearchAsync(user, Q("קפה"))));
        Assert.Equal(new[] { c }, Ids(await SearchAsync(user, Q("קבלה-77"))));
    }

    [Fact]
    public async Task A_whole_number_matches_its_shekel_and_a_decimal_matches_to_the_agora_never_part_of_an_amount()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var exact = await AddAsync(user, supplierId, categoryId, March, total: 1234.50m, subtotal: null, vat: null);
        var large = await AddAsync(user, supplierId, categoryId, March, total: 4500m, subtotal: null, vat: null);
        var cents = await AddAsync(user, supplierId, categoryId, March, total: 450.01m, subtotal: null, vat: null);
        var odd = await AddAsync(user, supplierId, categoryId, March, total: 464.57m, subtotal: null, vat: null);
        await AddAsync(user, supplierId, categoryId, March, total: 123m, subtotal: null, vat: null);

        Assert.Equal(new[] { exact }, Ids(await SearchAsync(user, Q("1,234.50"))));
        Assert.Equal(new[] { exact }, Ids(await SearchAsync(user, Q("₪1234.5"))));
        Assert.Equal(new[] { exact }, Ids(await SearchAsync(user, Q("1234"))));   // 1,234.00 to 1,234.99 (B9)
        Assert.Equal(new[] { odd }, Ids(await SearchAsync(user, Q("464"))));
        Assert.Equal(new[] { large }, Ids(await SearchAsync(user, Q("4500"))));
        Assert.Equal(new[] { cents }, Ids(await SearchAsync(user, Q("450")))); // 450.01, never 4,500.00
        Assert.Empty((await SearchAsync(user, Q("464.5"))).Items);              // exact: 464.50 only
        Assert.Empty((await SearchAsync(user, Q("1,23"))).Items);               // not an amount, so not 123.00 (T-8 b)
    }

    [Fact]
    public async Task An_invoice_with_no_total_is_found_and_summed_by_its_fallback_amount()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var preVatAndVat = await AddAsync(user, supplierId, categoryId, March, total: null, subtotal: 200m, vat: 36m);
        var lines = await AddAsync(user, supplierId, categoryId, March, total: null, subtotal: null, vat: null, linePrice: 77.70m);

        Assert.Equal(new[] { preVatAndVat }, Ids(await SearchAsync(user, Q("236"))));
        Assert.Equal(new[] { lines }, Ids(await SearchAsync(user, Q("77.7"))));

        var summary = (await SearchAsync(user)).Summary;
        Assert.Equal((2, 313.70m, 277.70m, 36m), (summary.Count, summary.Total, summary.PreVat, summary.Vat));
    }

    [Fact]
    public async Task A_period_holds_its_first_and_last_day_under_the_users_setting()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        await AddAsync(user, supplierId, categoryId, new DateOnly(2025, 2, 28));
        var first = await AddAsync(user, supplierId, categoryId, new DateOnly(2025, 3, 1));
        var last = await AddAsync(user, supplierId, categoryId, new DateOnly(2025, 3, 31));
        var april = await AddAsync(user, supplierId, categoryId, new DateOnly(2025, 4, 1));

        Assert.Equal(new[] { first, last }, Ids(await SearchAsync(user, "?period=2025-03-01")));

        var profile = (await user.Client.GetFromJsonAsync<ProfileDto>("/api/account/profile"))!;
        (await user.Client.PutAsJsonAsync("/api/account/profile", new UpdateProfileRequest
        {
            Username = profile.Username, ReportingPeriod = ReportingPeriodLength.TwoMonths,
        })).EnsureSuccessStatusCode();

        Assert.Equal(new[] { first, last, april }, Ids(await SearchAsync(user, "?period=2025-03-01")));
        // February doesn't start a two-month period.
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Client.GetAsync("/api/invoices/search?period=2025-02-01")).StatusCode);
    }

    [Fact]
    public async Task A_period_start_that_isnt_one_is_a_400()
    {
        var (user, _, _) = await NewUserAsync();

        var response = await user.Client.GetAsync("/api/invoices/search?period=2025-03-02");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("period", await response.Content.ReadAsStringAsync(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Supplier_and_category_filter_by_the_invoices_own_values()
    {
        var (user, acme, categoryId) = await NewUserAsync();
        var other = await user.CreateSupplierAsync("Other Ltd", taxId: null);
        var withCategory = await AddAsync(user, acme, categoryId, March);
        var otherSupplier = await AddAsync(user, other, categoryId, March);
        // No category of its own, though its line has one (older invoices, and lines the review filled).
        var onlyLines = await AddAsync(user, acme, categoryId: null, March, lineCategoryId: categoryId);

        Assert.Equal(new[] { withCategory, onlyLines }, Ids(await SearchAsync(user, $"?supplierId={acme}")));
        Assert.Equal(new[] { withCategory, otherSupplier }, Ids(await SearchAsync(user, $"?categoryId={categoryId}")));
        Assert.Equal(new[] { onlyLines }, Ids(await SearchAsync(user, "?noCategory=true")));
        Assert.Null((await SearchAsync(user, "?noCategory=true")).Items.Single().CategoryName);
    }

    [Fact]
    public async Task A_date_range_is_inclusive_and_takes_any_date()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var before = await AddAsync(user, supplierId, categoryId, new DateOnly(2025, 3, 9));
        var from = await AddAsync(user, supplierId, categoryId, new DateOnly(2025, 3, 10));
        var to = await AddAsync(user, supplierId, categoryId, new DateOnly(2025, 3, 20));
        var after = await AddAsync(user, supplierId, categoryId, new DateOnly(2025, 3, 21));
        var mistyped = await AddAsync(user, supplierId, categoryId, new DateOnly(1, 1, 1)); // dates aren't range-checked

        Assert.Equal(new[] { from, to }, Ids(await SearchAsync(user, "?from=2025-03-10&to=2025-03-20")));
        Assert.Equal(new[] { before, from, to, after, mistyped }.Order(), Ids(await SearchAsync(user, "?from=0001-01-01&to=9999-12-31")));
        Assert.Equal(new[] { mistyped }, Ids(await SearchAsync(user, "?to=0001-01-01")));
        Assert.Empty((await SearchAsync(user, "?period=9999-12-01")).Items);
    }

    [Fact]
    public async Task From_after_to_is_a_400()
    {
        var (user, _, _) = await NewUserAsync();

        var response = await user.Client.GetAsync("/api/invoices/search?from=2025-03-20&to=2025-03-10");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Filters_combine_with_and()
    {
        var (user, acme, categoryId) = await NewUserAsync("Acme Office");
        var other = await user.CreateSupplierAsync("Acme Other", taxId: null);
        var otherCategory = (await user.GetCategoriesAsync()).Skip(1).First().Id;
        var march15 = new DateOnly(2025, 3, 15);
        // Each of the others fails exactly one filter.
        var match = await AddAsync(user, acme, categoryId, march15, number: "MATCH-A");
        await AddAsync(user, acme, categoryId, march15, number: "OTHER-B");                    // q
        await AddAsync(user, other, categoryId, march15, number: "MATCH-C");                   // supplier
        await AddAsync(user, acme, otherCategory, march15, number: "MATCH-D");                 // category
        await AddAsync(user, acme, categoryId, new DateOnly(2025, 4, 15), number: "MATCH-E");  // period only
        await AddAsync(user, acme, categoryId, new DateOnly(2025, 3, 2), number: "MATCH-F");   // from only

        var result = await SearchAsync(user,
            $"?q=match&period=2025-03-01&supplierId={acme}&categoryId={categoryId}&from=2025-03-10&to=2025-04-30");

        Assert.Equal(new[] { match }, Ids(result));
        Assert.Equal((1, 1, 118m), (result.RowCount, result.Summary.Count, result.Summary.Total));
    }

    [Fact]
    public async Task Pages_hold_20_rows_newest_first_and_say_when_there_are_more()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        var ids = new List<int>();
        for (var n = 0; n < 20; n++)
            ids.Add(await AddAsync(user, supplierId, categoryId, March.AddDays(n % 3))); // ties on date, broken by id

        var exactly20 = await SearchAsync(user);
        Assert.Equal((20, 20, (int?)null), (exactly20.Items.Count, exactly20.RowCount, exactly20.NextOffset));

        ids.Add(await AddAsync(user, supplierId, categoryId, March));
        var first = await SearchAsync(user);
        var second = await SearchAsync(user, $"?offset={first.NextOffset}");

        Assert.Equal((20, 21, (int?)20), (first.Items.Count, first.RowCount, first.NextOffset));
        Assert.Equal((1, (int?)null), (second.Items.Count, second.NextOffset));
        var expected = first.Items.Concat(second.Items)
            .OrderByDescending(i => i.InvoiceDate).ThenByDescending(i => i.Id).Select(i => i.Id);
        Assert.Equal(expected, first.Items.Concat(second.Items).Select(i => i.Id));
        Assert.Equal(ids.Order(), first.Items.Concat(second.Items).Select(i => i.Id).Order());
    }

    [Fact]
    public async Task No_match_is_an_empty_page_with_zero_sums()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        await AddAsync(user, supplierId, categoryId, March);

        var result = await SearchAsync(user, Q("nothing like it"));
        var past = await SearchAsync(user, "?offset=500");

        Assert.Equal((0, 0, (int?)null, 0, 0m, 0m, 0m, 0), (result.Items.Count, result.RowCount, result.NextOffset,
            result.Summary.Count, result.Summary.Total, result.Summary.PreVat, result.Summary.Vat, result.Summary.NotCounted));
        Assert.Equal((0, 1, 1), (past.Items.Count, past.RowCount, past.Summary.Count));
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Client.GetAsync("/api/invoices/search?offset=-1")).StatusCode);
    }

    [Fact]
    public async Task The_summary_covers_every_page_not_only_the_first()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        for (var n = 1; n <= 25; n++)
            await AddAsync(user, supplierId, categoryId, March, total: n + 0.10m, subtotal: null, vat: 0.10m);

        var result = await SearchAsync(user);

        Assert.Equal(20, result.Items.Count);
        Assert.Equal((25, 25), (result.RowCount, result.Summary.Count));
        // Σ (n + 0.10) for n = 1..25, summed by SQLite from decimals stored as text.
        Assert.Equal((327.50m, 325.00m, 2.50m), (result.Summary.Total, result.Summary.PreVat, result.Summary.Vat));
    }

    [Fact]
    public async Task A_row_waiting_for_review_is_listed_but_not_summed()
    {
        var (user, supplierId, categoryId) = await NewUserAsync();
        await AddAsync(user, supplierId, categoryId, March, total: 100m);
        var pending = await AddAsync(user, supplierId, categoryId, March, total: 40m);
        await factory.WithDbAsync(db => db.Invoices.Where(i => i.Id == pending)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Status, InvoiceStatus.PendingReview)));

        var result = await SearchAsync(user);

        Assert.Equal(2, result.Items.Count);
        Assert.Equal(InvoiceStatus.PendingReview, result.Items.Single(i => i.Id == pending).Status);
        Assert.Equal((2, 1, 1, 100m), (result.RowCount, result.Summary.Count, result.Summary.NotCounted, result.Summary.Total));
    }

    [Fact]
    public async Task Another_users_invoices_are_never_matched_or_summed()
    {
        var (owner, ownerSupplier, ownerCategory) = await NewUserAsync("Owner Supplies");
        await AddAsync(owner, ownerSupplier, ownerCategory, March, total: 999m);
        var (intruder, intruderSupplier, intruderCategory) = await NewUserAsync("Intruder Shop");
        var own = await AddAsync(intruder, intruderSupplier, intruderCategory, March, total: 5m);

        Assert.Equal(new[] { own }, Ids(await SearchAsync(intruder)));
        Assert.Equal(5m, (await SearchAsync(intruder)).Summary.Total);
        foreach (var query in new[] { $"?supplierId={ownerSupplier}", $"?categoryId={ownerCategory}", Q("Owner"), Q("999") })
        {
            var result = await SearchAsync(intruder, query); // 200 and nothing: never a hint that the id exists
            Assert.Equal((0, 0, 0m), (result.RowCount, result.Summary.Count, result.Summary.Total));
        }
    }
}
