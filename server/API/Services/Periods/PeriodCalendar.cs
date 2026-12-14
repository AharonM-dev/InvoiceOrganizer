using API.Entities;

namespace API.Services.Periods;

/// <summary>A reporting period's span; both days are inclusive.</summary>
public readonly record struct PeriodSpan(DateOnly Start, DateOnly End)
{
    public bool Contains(DateOnly date) => date >= Start && date <= End;
}

/// <summary>Where periods start and end (G1-03). Two-month periods start in odd months: Jan, Mar, May, Jul, Sep, Nov.</summary>
public static class PeriodCalendar
{
    public static int Months(ReportingPeriodLength length) => length == ReportingPeriodLength.TwoMonths ? 2 : 1;

    /// <summary>The period that contains <paramref name="date"/>.</summary>
    public static PeriodSpan For(DateOnly date, ReportingPeriodLength length)
    {
        var months = Months(length);
        var startMonth = (date.Month - 1) / months * months + 1;
        var start = new DateOnly(date.Year, startMonth, 1);
        return new PeriodSpan(start, start.AddMonths(months).AddDays(-1));
    }

    /// <summary>True when <paramref name="start"/> is the first day of a period for this length.</summary>
    public static bool IsStart(DateOnly start, ReportingPeriodLength length) => For(start, length).Start == start;

    public static PeriodSpan Previous(PeriodSpan period, ReportingPeriodLength length) =>
        For(period.Start.AddDays(-1), length);
}
