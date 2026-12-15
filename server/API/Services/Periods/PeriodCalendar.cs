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
    /// <summary>The period list ignores dates before this, so a mistyped year (0026) can't make it endless.</summary>
    public static readonly DateOnly Earliest = new(2000, 1, 1);

    public static int Months(ReportingPeriodLength length) => length == ReportingPeriodLength.TwoMonths ? 2 : 1;

    /// <summary>The period that contains <paramref name="date"/>.</summary>
    public static PeriodSpan For(DateOnly date, ReportingPeriodLength length)
    {
        var months = Months(length);
        var startMonth = (date.Month - 1) / months * months + 1;
        var start = new DateOnly(date.Year, startMonth, 1);
        // December 9999 has no next month: its period ends on the last day there is.
        var end = date.Year == DateOnly.MaxValue.Year && startMonth + months > 12
            ? DateOnly.MaxValue
            : start.AddMonths(months).AddDays(-1);
        return new PeriodSpan(start, end);
    }

    /// <summary>True when <paramref name="start"/> is the first day of a period for this length.</summary>
    public static bool IsStart(DateOnly start, ReportingPeriodLength length) => For(start, length).Start == start;

    public static PeriodSpan Previous(PeriodSpan period, ReportingPeriodLength length)
    {
        if (period.Start == DateOnly.MinValue)
            throw new ArgumentOutOfRangeException(nameof(period), "There is no period before the first day of year 1.");
        return For(period.Start.AddDays(-1), length);
    }
}
