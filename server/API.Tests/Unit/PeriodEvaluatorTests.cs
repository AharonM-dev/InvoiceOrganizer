using API.Entities;
using API.Services.Periods;

namespace API.Tests.Unit;

public class PeriodCalendarTests
{
    [Theory]
    [InlineData("2026-01-31", "2026-01-01", "2026-02-28")]
    [InlineData("2026-02-28", "2026-01-01", "2026-02-28")]
    [InlineData("2026-03-01", "2026-03-01", "2026-04-30")]
    [InlineData("2028-02-29", "2028-01-01", "2028-02-29")] // leap year
    [InlineData("2026-12-31", "2026-11-01", "2026-12-31")]
    public void Two_month_periods_start_in_odd_months(string date, string start, string end)
    {
        var period = PeriodCalendar.For(DateOnly.Parse(date), ReportingPeriodLength.TwoMonths);

        Assert.Equal((DateOnly.Parse(start), DateOnly.Parse(end)), (period.Start, period.End));
    }

    [Fact]
    public void Monthly_periods_are_calendar_months()
    {
        var period = PeriodCalendar.For(new DateOnly(2026, 2, 14), ReportingPeriodLength.Month);

        Assert.Equal((new DateOnly(2026, 2, 1), new DateOnly(2026, 2, 28)), (period.Start, period.End));
        Assert.Equal(new DateOnly(2026, 1, 1), PeriodCalendar.Previous(period, ReportingPeriodLength.Month).Start);
    }

    [Theory]
    [InlineData(ReportingPeriodLength.Month, "9999-12-01")]
    [InlineData(ReportingPeriodLength.TwoMonths, "9999-11-01")]
    public void The_last_period_there_is_ends_on_the_last_day(ReportingPeriodLength length, string start)
    {
        var period = PeriodCalendar.For(DateOnly.MaxValue, length);

        Assert.Equal((DateOnly.Parse(start), DateOnly.MaxValue), (period.Start, period.End));
    }

    [Fact]
    public void There_is_no_period_before_year_one()
    {
        var first = PeriodCalendar.For(DateOnly.MinValue, ReportingPeriodLength.Month);

        Assert.Throws<ArgumentOutOfRangeException>(() => PeriodCalendar.Previous(first, ReportingPeriodLength.Month));
    }

    [Fact]
    public void The_previous_two_month_period_crosses_the_year()
    {
        var january = PeriodCalendar.For(new DateOnly(2026, 1, 10), ReportingPeriodLength.TwoMonths);

        Assert.Equal(new PeriodSpan(new DateOnly(2025, 11, 1), new DateOnly(2025, 12, 31)),
            PeriodCalendar.Previous(january, ReportingPeriodLength.TwoMonths));
    }

    [Theory]
    [InlineData("2026-03-01", ReportingPeriodLength.TwoMonths, true)]
    [InlineData("2026-04-01", ReportingPeriodLength.TwoMonths, false)]
    [InlineData("2026-04-01", ReportingPeriodLength.Month, true)]
    [InlineData("2026-04-02", ReportingPeriodLength.Month, false)]
    public void Only_the_first_day_of_a_period_is_a_start(string date, ReportingPeriodLength length, bool expected) =>
        Assert.Equal(expected, PeriodCalendar.IsStart(DateOnly.Parse(date), length));
}

public class PeriodEvaluatorTests
{
    private static readonly PeriodSpan March = new(new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31));
    private static readonly DateOnly AfterMarch = new(2026, 4, 1);
    private static readonly DateTime ExportedAt = new(2026, 4, 2, 9, 0, 0, DateTimeKind.Utc);

    private static CountedInvoice Invoice(int id, decimal vat = 18m, DateTime? updatedAt = null) =>
        new(id, 100m + vat, vat, updatedAt ?? ExportedAt.AddDays(-1));

    private static ReportingPeriod Exported(DateOnly? sentAt = null, params CountedInvoice[] snapshot) => new()
    {
        Start = March.Start,
        End = March.End,
        ExportedAt = ExportedAt,
        SentAt = sentAt,
        ExportedInvoices = snapshot.Select(i => new ReportingPeriodExportedInvoice { InvoiceId = i.InvoiceId, Total = i.Total, Vat = i.Vat }).ToList(),
    };

    [Fact]
    public void The_last_day_of_the_period_is_still_open() =>
        Assert.Equal(PeriodState.Open, PeriodEvaluator.Evaluate(March, March.End, [Invoice(1)], 0, null).State);

    [Fact]
    public void An_ended_period_is_ready_only_when_nothing_waits()
    {
        Assert.Equal(PeriodState.Ready, PeriodEvaluator.Evaluate(March, AfterMarch, [Invoice(1)], 0, null).State);
        Assert.Equal(PeriodState.Open, PeriodEvaluator.Evaluate(March, AfterMarch, [Invoice(1)], 1, null).State);
        Assert.Equal(PeriodState.Open, PeriodEvaluator.Evaluate(March, AfterMarch, [], 1, null).State);
        Assert.Equal(PeriodState.NoInvoices, PeriodEvaluator.Evaluate(March, AfterMarch, [], 0, null).State);
    }

    [Fact]
    public void A_record_without_an_export_does_not_change_the_state() =>
        Assert.Equal(PeriodState.Ready, PeriodEvaluator.Evaluate(March, AfterMarch, [Invoice(1)], 0,
            new ReportingPeriod { Start = March.Start, End = March.End }).State);

    [Fact]
    public void Exported_and_sent_states_follow_the_record_even_with_items_waiting()
    {
        Assert.Equal(PeriodState.AwaitingSend, PeriodEvaluator.Evaluate(March, AfterMarch, [Invoice(1)], 3, Exported(null, Invoice(1))).State);
        Assert.Equal(PeriodState.Sent, PeriodEvaluator.Evaluate(March, AfterMarch, [Invoice(1)], 0, Exported(AfterMarch, Invoice(1))).State);
    }

    [Fact]
    public void Changes_list_added_fixed_and_deleted_invoices_with_the_vat_difference()
    {
        var record = Exported(null, Invoice(1), Invoice(2), Invoice(3, vat: 36m));
        CountedInvoice[] now =
        [
            Invoice(1),                                         // unchanged
            Invoice(2, updatedAt: ExportedAt.AddMinutes(5)),    // edited, same amounts: still a fix
            Invoice(4, vat: 1.8m),                              // added
        ];

        var evaluation = PeriodEvaluator.Evaluate(March, AfterMarch, now, 0, record);

        Assert.True(evaluation.Changed);
        Assert.Equal([(PeriodChangeKind.Fixed, 2, 0m), (PeriodChangeKind.Added, 4, 1.8m), (PeriodChangeKind.Deleted, 3, -36m)],
            evaluation.Changes.Select(c => (c.Kind, c.InvoiceId, c.VatDifference)));
    }

    [Fact]
    public void Different_amounts_count_as_a_fix_even_without_a_newer_stamp()
    {
        var record = Exported(null, Invoice(1));

        var change = Assert.Single(PeriodEvaluator.Evaluate(March, AfterMarch, [Invoice(1, vat: 17m)], 0, record).Changes);

        Assert.Equal((PeriodChangeKind.Fixed, -1m), (change.Kind, change.VatDifference));
    }
}
