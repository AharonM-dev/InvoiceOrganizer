using System.Text.Json.Serialization;
using API.Entities;

namespace API.Services.Periods;

/// <summary>An approved invoice with the amounts summed figures use (<c>InvoiceAmounts</c>) and what the breakdown groups by.</summary>
public sealed record SummaryInvoice(
    DateOnly Date, decimal Total, decimal PreVat, decimal Vat,
    int? CategoryId, string? CategoryName, int SupplierId, string SupplierName);

/// <summary>Something waiting for review, dated in a period; <see cref="Estimate"/> is null when no total was extracted.</summary>
public sealed record PendingItem(DateOnly Date, decimal? Estimate);

/// <summary>
/// What a row of "where the money went" stands for. Codes only: the client owns the wording (Q-10). Sent in
/// kebab-case, like the other codes (D-20).
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<CategoryShareKind>))]
public enum CategoryShareKind
{
    [JsonStringEnumMemberName("category")]
    Category,

    /// <summary>Invoices with no category; ranked like a category.</summary>
    [JsonStringEnumMemberName("uncategorized")]
    Uncategorized,

    /// <summary>Everything after the top categories.</summary>
    [JsonStringEnumMemberName("other")]
    Other,
}

public sealed record PendingSummary(int Count, int EstimatedCount, decimal Estimate);

public sealed record CategoryShare(CategoryShareKind Kind, int? CategoryId, string? CategoryName, decimal Amount, int InvoiceCount);

public sealed record SupplierShare(int SupplierId, string SupplierName, decimal Amount, int InvoiceCount);

/// <summary>
/// One bar of the comparison chart: a whole period's total, or so far when <see cref="Partial"/>. On an earlier bar
/// while the period on screen is open, <see cref="SameDays"/> is the part the comparison counts: its first
/// <see cref="PeriodComparison.Days"/> days, so the chart shows what the sentence compares (D-30, A2). Null on the
/// current bar (it is to date), and once the period has ended: then the bars are compared whole.
/// </summary>
public sealed record PeriodBar(DateOnly Start, DateOnly End, decimal Total, bool Partial, decimal? SameDays);

/// <summary>
/// The period compared with the average of up to <see cref="PeriodSummaryCalculator.ComparedPeriods"/> earlier periods
/// (G4-02 a), each over its first <see cref="Days"/> days. <see cref="Average"/> is null when no earlier period counts.
/// </summary>
public sealed record PeriodComparison(int Days, bool Partial, decimal Current, decimal? Average, int PeriodsUsed, IReadOnlyList<PeriodBar> Bars);

public sealed record PeriodSummary(
    decimal Total, decimal PreVat, decimal Vat,
    PendingSummary Pending, PeriodComparison Comparison,
    IReadOnlyList<CategoryShare> Categories, IReadOnlyList<SupplierShare> Suppliers);

/// <summary>
/// The home screen's figures for one period (spec §4.1 areas 2–4, §5.1): totals, pending estimate, the comparison
/// with earlier periods and where the money went. Pure, so it is unit-tested without a database.
/// </summary>
public static class PeriodSummaryCalculator
{
    public const int ComparedPeriods = 6;
    public const int Bars = 6;
    public const int TopCategories = 5;
    public const int TopSuppliers = 5;

    /// <param name="invoices">All of the user's approved invoices (earlier periods are needed for the comparison).</param>
    /// <param name="pending">All of the user's pending items.</param>
    public static PeriodSummary Calculate(PeriodSpan span, ReportingPeriodLength length, DateOnly today,
        IReadOnlyCollection<SummaryInvoice> invoices, IEnumerable<PendingItem> pending)
    {
        var inPeriod = invoices.Where(i => span.Contains(i.Date)).ToList();

        var pendingInPeriod = pending.Where(p => span.Contains(p.Date)).ToList();
        var estimated = pendingInPeriod.Where(p => p.Estimate is not null).ToList();

        return new PeriodSummary(
            inPeriod.Sum(i => i.Total),
            inPeriod.Sum(i => i.PreVat),
            inPeriod.Sum(i => i.Vat),
            new PendingSummary(pendingInPeriod.Count, estimated.Count, estimated.Sum(p => p.Estimate!.Value)),
            Compare(span, length, today, invoices),
            Categories(inPeriod),
            Suppliers(inPeriod));
    }

    /// <summary>
    /// How many days of each period to compare: the days so far, today included, while <paramref name="today"/> is in
    /// the period (it is partial: still open), else the whole period (an ended one, or one that has not started).
    /// </summary>
    public static (int Days, bool Partial) ComparisonDays(PeriodSpan span, DateOnly today) =>
        span.Contains(today)
            ? (today.DayNumber - span.Start.DayNumber + 1, true)
            : (Length(span), false);

    private static int Length(PeriodSpan span) => span.End.DayNumber - span.Start.DayNumber + 1;

    /// <summary>
    /// The part of <paramref name="period"/> compared: its first <paramref name="days"/> days, never past its end.
    /// So the same number of days from the start, whatever the months' lengths (G4-02 a; user, R2.3).
    /// </summary>
    public static PeriodSpan Window(PeriodSpan period, int days)
    {
        var end = period.Start.AddDays(days - 1);
        return new PeriodSpan(period.Start, end < period.End ? end : period.End);
    }

    private static PeriodComparison Compare(PeriodSpan span, ReportingPeriodLength length, DateOnly today,
        IReadOnlyCollection<SummaryInvoice> invoices)
    {
        var (days, partial) = ComparisonDays(span, today);
        // While the period is open, its last day too, earlier periods count over their first `days` days (D-14).
        // Once it has ended they count whole, even when longer: a 31-day January against an ended 28-day February.
        var whole = !partial;

        decimal SumIn(PeriodSpan s) => invoices.Where(i => s.Contains(i.Date)).Sum(i => i.Total);

        // Earlier periods count, with 0 when empty, only from the period of the user's first invoice on.
        var firstDate = invoices.Select(i => i.Date).Where(d => d >= PeriodCalendar.Earliest).DefaultIfEmpty().Min();
        var firstStart = firstDate == default ? (DateOnly?)null : PeriodCalendar.For(firstDate, length).Start;

        var earlier = new List<PeriodSpan>();
        for (var p = span; earlier.Count < Math.Max(ComparedPeriods, Bars - 1) && p.Start > PeriodCalendar.Earliest;)
        {
            p = PeriodCalendar.Previous(p, length);
            if (firstStart is null || p.Start < firstStart)
                break;
            earlier.Add(p);
        }

        var compared = earlier.Take(ComparedPeriods).Select(p => SumIn(whole ? p : Window(p, days))).ToList();
        decimal? average = compared.Count == 0 ? null : Math.Round(compared.Average(), 2, MidpointRounding.AwayFromZero);

        decimal? SameDaysIn(PeriodSpan p) => whole ? null : SumIn(Window(p, days));

        var bars = earlier.Take(Bars - 1).Reverse()
            .Select(p => new PeriodBar(p.Start, p.End, SumIn(p), false, SameDaysIn(p)))
            .Append(new PeriodBar(span.Start, span.End, SumIn(span), partial, null))
            .ToList();

        return new PeriodComparison(days, partial, SumIn(whole ? span : Window(span, days)), average, compared.Count, bars);
    }

    private static List<CategoryShare> Categories(List<SummaryInvoice> invoices)
    {
        var ranked = invoices
            .GroupBy(i => i.CategoryId)
            .Select(g => new CategoryShare(
                g.Key is null ? CategoryShareKind.Uncategorized : CategoryShareKind.Category,
                g.Key, g.First().CategoryName, g.Sum(i => i.Total), g.Count()))
            .OrderByDescending(c => c.Amount).ThenBy(c => c.Kind).ThenBy(c => c.CategoryName, StringComparer.Ordinal).ThenBy(c => c.CategoryId)
            .ToList();

        var rest = ranked.Skip(TopCategories).ToList();
        var shares = ranked.Take(TopCategories).ToList();
        if (rest.Count > 0)
            shares.Add(new CategoryShare(CategoryShareKind.Other, null, null, rest.Sum(c => c.Amount), rest.Sum(c => c.InvoiceCount)));
        return shares;
    }

    private static List<SupplierShare> Suppliers(List<SummaryInvoice> invoices) =>
        invoices
            .GroupBy(i => i.SupplierId)
            .Select(g => new SupplierShare(g.Key, g.First().SupplierName, g.Sum(i => i.Total), g.Count()))
            .OrderByDescending(s => s.Amount).ThenBy(s => s.SupplierName, StringComparer.Ordinal).ThenBy(s => s.SupplierId)
            .Take(TopSuppliers)
            .ToList();
}
