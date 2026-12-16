using API.Entities;
using API.Services.Periods;

namespace API.Tests.Unit;

public class PeriodSummaryCalculatorTests
{
    private const ReportingPeriodLength Month = ReportingPeriodLength.Month;
    private const ReportingPeriodLength TwoMonths = ReportingPeriodLength.TwoMonths;

    private static PeriodSpan PeriodOf(string date, ReportingPeriodLength length = Month) =>
        PeriodCalendar.For(DateOnly.Parse(date), length);

    private static SummaryInvoice Inv(string date, decimal total, decimal vat = 0m, int? categoryId = 1, int supplierId = 1) =>
        new(DateOnly.Parse(date), total, total - vat, vat, categoryId, categoryId is null ? null : $"Category {categoryId}",
            supplierId, $"Supplier {supplierId}");

    private static PeriodSummary Calculate(PeriodSpan span, string today, IReadOnlyCollection<SummaryInvoice> invoices,
        ReportingPeriodLength length = Month, params PendingItem[] pending) =>
        PeriodSummaryCalculator.Calculate(span, length, DateOnly.Parse(today), invoices, pending);

    [Theory]
    // Monthly, open on the 14th: the first 14 days of February.
    [InlineData("2027-03-14", "2027-02-01", Month, 14, true, "2027-02-14")]
    // Monthly, open on the 31st: February is shorter, so all of it.
    [InlineData("2027-03-31", "2027-02-01", Month, 31, true, "2027-02-28")]
    // Two months, open on 10 Feb (41 days in): the first 41 days of Nov–Dec (user's choice, R2.3).
    [InlineData("2027-02-10", "2026-11-01", TwoMonths, 41, true, "2026-12-11")]
    public void An_open_period_compares_the_same_number_of_days_from_each_start(
        string today, string earlierStart, ReportingPeriodLength length, int days, bool partial, string windowEnd)
    {
        var current = PeriodOf(today, length);

        Assert.Equal((days, partial), PeriodSummaryCalculator.ComparisonDays(current, DateOnly.Parse(today)));
        var window = PeriodSummaryCalculator.Window(PeriodOf(earlierStart, length), days);
        Assert.Equal((DateOnly.Parse(earlierStart), DateOnly.Parse(windowEnd)), (window.Start, window.End));
    }

    [Fact]
    public void An_open_period_counts_only_the_same_days_of_earlier_periods()
    {
        var march = PeriodOf("2027-03-01");
        var invoices = new[]
        {
            Inv("2027-02-03", 100m), Inv("2027-02-20", 1_000m), // February: only the 3rd is within the first 14 days
            Inv("2027-03-02", 50m), Inv("2027-03-25", 7m),      // March: the 25th is after today (future-dated)
        };

        var comparison = Calculate(march, "2027-03-14", invoices).Comparison;

        Assert.Equal((14, true, 50m, 100m, 1), (comparison.Days, comparison.Partial, comparison.Current, comparison.Average, comparison.PeriodsUsed));
        // Bars are whole periods; the current one is flagged partial and shows everything dated in it. An earlier one
        // carries its first 14 days, the part the sentence compares (D-30, A2).
        Assert.Equal([(1_100m, false, (decimal?)100m), (57m, true, null)],
            comparison.Bars.Select(b => (b.Total, b.Partial, b.SameDays)));
    }

    [Fact]
    public void On_its_last_day_an_open_period_still_compares_the_same_number_of_days()
    {
        var april = PeriodOf("2027-04-01");
        var invoices = new[] { Inv("2027-03-05", 100m), Inv("2027-03-31", 500m), Inv("2027-04-02", 40m) };

        var comparison = Calculate(april, "2027-04-30", invoices).Comparison;

        // 30 days so far: 1–30 March, so the 31st is out while April is open (D-14).
        Assert.Equal((30, true, 40m, 100m, 1), (comparison.Days, comparison.Partial, comparison.Current, comparison.Average, comparison.PeriodsUsed));
    }

    [Fact]
    public void An_ended_period_compares_whole_earlier_periods_even_when_they_are_longer()
    {
        var february = PeriodOf("2027-02-01");
        var invoices = new[] { Inv("2027-01-30", 300m), Inv("2027-02-10", 200m) };

        var comparison = Calculate(february, "2027-05-01", invoices).Comparison;

        // January's 30th is past day 28, but an ended February compares all of January.
        Assert.Equal((28, false, 200m, 300m, 1), (comparison.Days, comparison.Partial, comparison.Current, comparison.Average, comparison.PeriodsUsed));
        // Compared whole, so the bars are whole: no same-day part.
        Assert.All(comparison.Bars, b => Assert.Null(b.SameDays));
    }

    [Fact]
    public void Fewer_than_six_earlier_periods_count_from_the_first_invoice_with_empty_ones_as_zero()
    {
        var may = PeriodOf("2027-05-01");
        // First invoice in January; February and March are empty, April has 400.
        var invoices = new[] { Inv("2027-01-15", 200m), Inv("2027-04-02", 400m), Inv("2027-05-02", 90m) };

        var comparison = Calculate(may, "2027-06-10", invoices).Comparison;

        Assert.Equal(4, comparison.PeriodsUsed); // Jan–Apr; December and before are before the first invoice
        Assert.Equal(150m, comparison.Average);  // (200 + 0 + 0 + 400) / 4
        Assert.Equal(
            [new DateOnly(2027, 1, 1), new DateOnly(2027, 2, 1), new DateOnly(2027, 3, 1), new DateOnly(2027, 4, 1), new DateOnly(2027, 5, 1)],
            comparison.Bars.Select(b => b.Start));
    }

    [Fact]
    public void At_most_six_earlier_periods_are_averaged_and_six_bars_shown()
    {
        var december = PeriodOf("2027-12-01");
        var invoices = Enumerable.Range(1, 12).Select(m => Inv($"2027-{m:00}-05", m * 10m)).ToList();

        var comparison = Calculate(december, "2028-01-15", invoices).Comparison;

        Assert.Equal(6, comparison.PeriodsUsed);
        Assert.Equal(85m, comparison.Average); // June–November: (60 + 70 + … + 110) / 6
        Assert.Equal(6, comparison.Bars.Count);
        Assert.Equal((new DateOnly(2027, 7, 1), new DateOnly(2027, 12, 1)), (comparison.Bars[0].Start, comparison.Bars[^1].Start));
    }

    [Fact]
    public void A_user_with_no_invoices_has_no_comparison_and_one_empty_bar()
    {
        var summary = Calculate(PeriodOf("2027-03-01"), "2027-03-14", []);

        Assert.Equal((0m, 0m, 0m), (summary.Total, summary.PreVat, summary.Vat));
        Assert.Equal((null, 0), (summary.Comparison.Average, summary.Comparison.PeriodsUsed));
        Assert.Equal((0m, true), (Assert.Single(summary.Comparison.Bars).Total, summary.Comparison.Bars[0].Partial));
        Assert.Empty(summary.Categories);
        Assert.Empty(summary.Suppliers);
        Assert.Equal(new PendingSummary(0, 0, 0m), summary.Pending);
    }

    [Fact]
    public void The_comparison_crosses_the_year()
    {
        var february = PeriodOf("2027-02-01");
        // First invoice in October 2026; November is empty.
        var invoices = new[]
        {
            Inv("2026-10-15", 200m), Inv("2026-12-03", 300m), Inv("2027-01-20", 100m), Inv("2027-02-10", 50m),
        };

        var comparison = Calculate(february, "2027-03-10", invoices).Comparison;

        Assert.Equal((4, 150m), (comparison.PeriodsUsed, comparison.Average)); // (200 + 0 + 300 + 100) / 4
        Assert.Equal(
            [new DateOnly(2026, 10, 1), new DateOnly(2026, 11, 1), new DateOnly(2026, 12, 1), new DateOnly(2027, 1, 1), new DateOnly(2027, 2, 1)],
            comparison.Bars.Select(b => b.Start));
    }

    [Fact]
    public void Two_month_periods_compare_two_month_periods()
    {
        var marApr = PeriodOf("2027-03-01", TwoMonths);
        var invoices = new[] { Inv("2027-01-20", 100m), Inv("2027-02-25", 50m), Inv("2027-04-01", 70m) };

        var comparison = Calculate(marApr, "2027-06-01", invoices, TwoMonths).Comparison;

        Assert.Equal((61, false, 70m, 150m, 1), (comparison.Days, comparison.Partial, comparison.Current, comparison.Average, comparison.PeriodsUsed));
        Assert.Equal([(new DateOnly(2027, 1, 1), new DateOnly(2027, 2, 28)), (marApr.Start, marApr.End)],
            comparison.Bars.Select(b => (b.Start, b.End)));
    }

    [Fact]
    public void Totals_and_pending_cover_only_the_period()
    {
        var march = PeriodOf("2027-03-01");
        var invoices = new[] { Inv("2027-03-02", 118m, vat: 18m), Inv("2027-03-09", 50m), Inv("2027-04-01", 999m, vat: 99m) };
        PendingItem[] pending = [new(new DateOnly(2027, 3, 5), 200m), new(new DateOnly(2027, 3, 6), null), new(new DateOnly(2027, 4, 2), 80m)];

        var summary = Calculate(march, "2027-03-20", invoices, Month, pending);

        Assert.Equal((168m, 150m, 18m), (summary.Total, summary.PreVat, summary.Vat));
        Assert.Equal(new PendingSummary(Count: 2, EstimatedCount: 1, Estimate: 200m), summary.Pending);
    }

    [Fact]
    public void The_top_five_categories_then_other_with_uncategorised_ranked_like_a_category()
    {
        var march = PeriodOf("2027-03-01");
        var invoices = new List<SummaryInvoice>
        {
            Inv("2027-03-01", 700m, categoryId: null),
            Inv("2027-03-02", 600m, categoryId: 1), Inv("2027-03-03", 100m, categoryId: 1), // 700, ties uncategorised
            Inv("2027-03-04", 500m, categoryId: 2),
            Inv("2027-03-05", 400m, categoryId: 3),
            Inv("2027-03-06", 300m, categoryId: 4),
            Inv("2027-03-07", 200m, categoryId: 5),
            Inv("2027-03-08", 100m, categoryId: 6),
        };

        var categories = Calculate(march, "2027-04-01", invoices).Categories;

        Assert.Equal(
            [
                (CategoryShareKind.Category, (int?)1, 700m, 2),
                (CategoryShareKind.Uncategorized, null, 700m, 1),
                (CategoryShareKind.Category, 2, 500m, 1),
                (CategoryShareKind.Category, 3, 400m, 1),
                (CategoryShareKind.Category, 4, 300m, 1),
                (CategoryShareKind.Other, null, 300m, 2), // categories 5 and 6
            ],
            categories.Select(c => (c.Kind, c.CategoryId, c.Amount, c.InvoiceCount)));
        Assert.Null(categories[1].CategoryName); // a code, not a label
    }

    [Fact]
    public void The_top_five_suppliers_by_amount()
    {
        var march = PeriodOf("2027-03-01");
        var invoices = Enumerable.Range(1, 7).Select(s => Inv($"2027-03-{s:00}", s * 10m, supplierId: s))
            .Append(Inv("2027-03-20", 100m, supplierId: 1))
            .ToList();

        var suppliers = Calculate(march, "2027-04-01", invoices).Suppliers;

        Assert.Equal([(1, 110m, 2), (7, 70m, 1), (6, 60m, 1), (5, 50m, 1), (4, 40m, 1)],
            suppliers.Select(s => (s.SupplierId, s.Amount, s.InvoiceCount)));
        Assert.Equal("Supplier 1", suppliers[0].SupplierName);
    }
}
