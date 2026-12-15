using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using API.Constants;
using API.DTOs;
using API.DTOs.Ocr;
using API.DTOs.Periods;
using API.Entities;
using API.Services.Periods;
using API.Tests.Infrastructure;

namespace API.Tests.Integration;

/// <summary><c>GET api/periods/{start}/summary</c>: the home screen's figures (spec §4.1 areas 2–4).</summary>
public class PeriodSummaryTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    // Past months, so they are over whatever day the tests run.
    private static readonly DateOnly February = new(2025, 2, 1);
    private static readonly DateOnly March = new(2025, 3, 1);

    private static DateOnly Today => DateOnly.FromDateTime(DateTime.Now);

    /// <summary>An invoice with one line. With no invoice category, pass <paramref name="lineCategoryId"/>: an
    /// uncategorised invoice needs a category on each line.</summary>
    private static SaveInvoiceRequest Invoice(int supplierId, int? categoryId, DateOnly date,
        decimal subtotal = 100m, decimal? vat = 18m, decimal? total = 118m, int? lineCategoryId = null) => new()
    {
        SupplierId = supplierId,
        InvoiceNumber = $"SUM-{Guid.NewGuid():N}"[..12],
        InvoiceDate = date,
        DocumentType = DocumentType.TaxInvoice,
        CategoryId = categoryId,
        Subtotal = subtotal,
        VatAmount = vat,
        Total = total,
        Items = [new() { Name = "Line", UnitPrice = subtotal, Quantity = 1m, CategoryId = lineCategoryId }],
    };

    private static async Task<PeriodSummaryDto> GetSummaryAsync(TestUser user, DateOnly start)
    {
        var response = await user.Client.GetAsync($"/api/periods/{start:yyyy-MM-dd}/summary");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<PeriodSummaryDto>())!;
    }

    /// <summary>A document waiting for review, with its extracted draft (or none, when extraction failed).</summary>
    private Task AddPendingDocumentAsync(TestUser user, ExtractedData? draft, string status = OcrStatuses.PendingValidation) =>
        factory.WithDbAsync(async db =>
        {
            db.UploadedDocuments.Add(new UploadedDocument
            {
                UserId = user.Id,
                FilePath = $"uploads/{user.Id}/{Guid.NewGuid():N}.png",
                UploadedAt = DateTime.UtcNow,
                OcrStatus = status,
                ExtractedJson = draft is null ? null : JsonSerializer.Serialize(draft),
            });
            await db.SaveChangesAsync();
        });

    [Fact]
    public async Task A_period_has_its_totals_pending_estimate_comparison_and_breakdown()
    {
        var user = await factory.RegisterUserAsync("summary");
        var fuel = await user.CreateSupplierAsync("Fuel Co", "123456782");
        var office = await user.CreateSupplierAsync("Office Co", "514713288");
        var categoryId = (await user.GetCategoriesAsync()).First().Id;

        await user.CreateManualInvoiceAsync(Invoice(fuel, categoryId, February.AddDays(3), 200m, 36m, 236m));
        await user.CreateManualInvoiceAsync(Invoice(fuel, categoryId, March.AddDays(1), 100m, 18m, 118m));
        await user.CreateManualInvoiceAsync(Invoice(office, null, March.AddDays(9), 50m, null, 50m, lineCategoryId: categoryId)); // no VAT, no category
        // Waiting for review: in March one with an extracted total and one without; one in February.
        await AddPendingDocumentAsync(user, new ExtractedData { InvoiceDate = March.AddDays(4), Total = 300m });
        await AddPendingDocumentAsync(user, new ExtractedData { InvoiceDate = March.AddDays(5), Subtotal = 100m });
        await AddPendingDocumentAsync(user, new ExtractedData { InvoiceDate = February.AddDays(1), Total = 999m }); // February's

        var summary = await GetSummaryAsync(user, March);

        Assert.Equal((March, new DateOnly(2025, 3, 31), PeriodState.Open), (summary.Period.Start, summary.Period.End, summary.Period.State));
        Assert.Equal((168m, 150m, 18m), (summary.Total, summary.PreVat, summary.Vat));
        Assert.Equal(new PendingSummary(Count: 2, EstimatedCount: 1, Estimate: 300m), summary.Pending);

        var comparison = summary.Comparison;
        Assert.Equal((31, false, 168m, 236m, 1), (comparison.Days, comparison.Partial, comparison.Current, comparison.Average, comparison.PeriodsUsed));
        Assert.Equal([(February, 236m), (March, 168m)], comparison.Bars.Select(b => (b.Start, b.Total)));

        Assert.Equal([(CategoryShareKind.Category, (int?)categoryId, 118m), (CategoryShareKind.Uncategorized, null, 50m)],
            summary.Categories.Select(c => (c.Kind, c.CategoryId, c.Amount)));
        Assert.Equal([(fuel, "Fuel Co", 118m), (office, "Office Co", 50m)],
            summary.Suppliers.Select(s => (s.SupplierId, s.SupplierName, s.Amount)));
    }

    [Fact]
    public async Task Codes_not_labels_are_returned_for_the_breakdown()
    {
        var user = await factory.RegisterUserAsync("summary");
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        await user.CreateManualInvoiceAsync(Invoice(supplierId, null, March, lineCategoryId: categoryId));

        var json = await user.Client.GetStringAsync($"/api/periods/{March:yyyy-MM-dd}/summary");

        Assert.Contains("\"kind\":\"Uncategorized\"", json);
    }

    [Fact]
    public async Task A_period_with_no_data_is_empty()
    {
        var user = await factory.RegisterUserAsync("summary");

        var summary = await GetSummaryAsync(user, March);

        Assert.Equal(PeriodState.NoInvoices, summary.Period.State);
        Assert.Equal((0m, 0m, 0m), (summary.Total, summary.PreVat, summary.Vat));
        Assert.Equal(new PendingSummary(0, 0, 0m), summary.Pending);
        Assert.Equal((null, 0), (summary.Comparison.Average, summary.Comparison.PeriodsUsed));
        Assert.Equal(0m, Assert.Single(summary.Comparison.Bars).Total);
        Assert.Empty(summary.Categories);
        Assert.Empty(summary.Suppliers);
    }

    [Fact]
    public async Task The_current_period_is_partial_and_compared_over_the_days_so_far()
    {
        var user = await factory.RegisterUserAsync("summary");
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        var current = PeriodCalendar.For(Today, ReportingPeriodLength.Month);
        var previous = PeriodCalendar.Previous(current, ReportingPeriodLength.Month);
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, previous.Start, total: 40m));
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, Today, total: 60m));

        var comparison = (await GetSummaryAsync(user, current.Start)).Comparison;

        Assert.Equal((Today.Day, true, 60m, 40m, 1), (comparison.Days, comparison.Partial, comparison.Current, comparison.Average, comparison.PeriodsUsed));
        Assert.True(comparison.Bars[^1].Partial);
        Assert.False(comparison.Bars[0].Partial);
    }

    [Fact]
    public async Task Two_month_periods_are_summarised_as_two_months()
    {
        var user = await factory.RegisterUserAsync("summary");
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        var profile = (await user.Client.GetFromJsonAsync<ProfileDto>("/api/account/profile"))!;
        (await user.Client.PutAsJsonAsync("/api/account/profile",
            new UpdateProfileRequest { Username = profile.Username, ReportingPeriod = ReportingPeriodLength.TwoMonths })).EnsureSuccessStatusCode();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, new DateOnly(2025, 1, 20), total: 100m));
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, March, total: 30m));
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, new DateOnly(2025, 4, 30), total: 70m));

        var summary = await GetSummaryAsync(user, March);

        Assert.Equal((new DateOnly(2025, 4, 30), 100m), (summary.Period.End, summary.Total));
        Assert.Equal((61, 100m, 1), (summary.Comparison.Days, summary.Comparison.Average, summary.Comparison.PeriodsUsed));
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Client.GetAsync("/api/periods/2025-04-01/summary")).StatusCode);
    }

    [Fact]
    public async Task A_future_dated_invoice_shows_in_its_own_periods_summary()
    {
        var user = await factory.RegisterUserAsync("summary");
        var supplierId = await user.CreateSupplierAsync();
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        await user.CreateManualInvoiceAsync(Invoice(supplierId, categoryId, new DateOnly(9999, 12, 31), total: 25m));

        var summary = await GetSummaryAsync(user, new DateOnly(9999, 12, 1));

        Assert.Equal((DateOnly.MaxValue, 25m), (summary.Period.End, summary.Total));
    }

    [Fact]
    public async Task Summaries_never_count_another_users_invoices()
    {
        var day = March.AddDays(11);
        var other = await factory.RegisterUserAsync("intruder");
        var otherSupplier = await other.CreateSupplierAsync("Other's supplier");
        await other.CreateManualInvoiceAsync(Invoice(otherSupplier, (await other.GetCategoriesAsync()).First().Id, day, total: 5_000m));
        await AddPendingDocumentAsync(other, new ExtractedData { InvoiceDate = day, Total = 7_000m });

        var user = await factory.RegisterUserAsync("owner");
        var supplierId = await user.CreateSupplierAsync();
        await user.CreateManualInvoiceAsync(Invoice(supplierId, (await user.GetCategoriesAsync()).First().Id, day, total: 118m));

        var summary = await GetSummaryAsync(user, March);
        Assert.Equal((118m, 1), (summary.Total, summary.Period.InvoiceCount));
        Assert.Equal(new PendingSummary(0, 0, 0m), summary.Pending);
        Assert.Equal(supplierId, Assert.Single(summary.Suppliers).SupplierId);
        Assert.Equal(118m, Assert.Single(summary.Categories).Amount);
        Assert.Equal(118m, summary.Comparison.Current);
        Assert.Equal(118m, summary.Comparison.Bars.Sum(b => b.Total));

        // The existing summary endpoints (CountedInvoices(userId), from the PR #50 review; D-4).
        var range = $"from={day:yyyy-MM-dd}&to={day:yyyy-MM-dd}";
        var client = user.Client;
        var totals = new[]
        {
            Assert.Single((await client.GetFromJsonAsync<List<DaySummaryDto>>($"/api/invoices/summary/by-day?{range}"))!).Total,
            Assert.Single((await client.GetFromJsonAsync<List<WeekSummaryDto>>($"/api/invoices/summary/by-week?{range}"))!).Total,
            Assert.Single((await client.GetFromJsonAsync<List<MonthSummaryDto>>("/api/invoices/summary/by-month?year=2025"))!).Total,
            Assert.Single((await client.GetFromJsonAsync<List<YearSummaryDto>>($"/api/invoices/summary/by-year?{range}"))!).Total,
            Assert.Single((await client.GetFromJsonAsync<List<SupplierSummaryDto>>("/api/invoices/summary/by-supplier?year=2025&month=3"))!).Total,
            Assert.Single((await client.GetFromJsonAsync<List<CategorySummaryDto>>($"/api/invoices/summary/by-category?{range}"))!).Total,
        };
        Assert.All(totals, total => Assert.Equal(118m, total));
    }
}
