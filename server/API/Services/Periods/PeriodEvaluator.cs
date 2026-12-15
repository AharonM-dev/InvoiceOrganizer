using System.Text.Json.Serialization;
using API.Entities;

namespace API.Services.Periods;

/// <summary>
/// A period's state (spec §5.2, G2-07, G4-01, G4-06). Codes only: the client owns the wording (Q-10).
/// "Ready" says only that everything captured for the period is approved; it never claims that all of
/// the business's invoices are in the system (G2-07). Sent in kebab-case, like the other codes (D-20).
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PeriodState>))]
public enum PeriodState
{
    /// <summary>Not over yet, or something captured for it is still waiting for review.</summary>
    [JsonStringEnumMemberName("open")]
    Open,

    /// <summary>Over, and everything captured for it is approved.</summary>
    [JsonStringEnumMemberName("ready")]
    Ready,

    /// <summary>Exported (the file was downloaded), not marked as sent.</summary>
    [JsonStringEnumMemberName("awaiting-send")]
    AwaitingSend,

    /// <summary>The user marked it as sent to the accountant.</summary>
    [JsonStringEnumMemberName("sent")]
    Sent,

    /// <summary>Over, with nothing captured for it: no state tag and no export (G4-01 b).</summary>
    [JsonStringEnumMemberName("no-invoices")]
    NoInvoices,
}

/// <summary>How an invoice changed since the period's export. Codes only, in kebab-case (D-20).</summary>
[JsonConverter(typeof(JsonStringEnumConverter<PeriodChangeKind>))]
public enum PeriodChangeKind
{
    [JsonStringEnumMemberName("added")]
    Added,

    [JsonStringEnumMemberName("fixed")]
    Fixed,

    [JsonStringEnumMemberName("deleted")]
    Deleted,
}

/// <summary>An approved invoice of the period, with the amounts that summed figures use (<c>InvoiceAmounts</c>).</summary>
public sealed record CountedInvoice(int InvoiceId, decimal Total, decimal Vat, DateTime UpdatedAt);

/// <summary>An invoice that changed since the period's export, with its amounts before and after.</summary>
public sealed record PeriodChange(PeriodChangeKind Kind, int InvoiceId,
    decimal? TotalBefore, decimal? TotalAfter, decimal? VatBefore, decimal? VatAfter)
{
    public decimal VatDifference => (VatAfter ?? 0m) - (VatBefore ?? 0m);
}

public sealed record PeriodEvaluation(PeriodState State, IReadOnlyList<PeriodChange> Changes)
{
    /// <summary>"Changed since the export": an invoice was added, fixed or deleted after it (G4-05 a).</summary>
    public bool Changed => Changes.Count > 0;
}

/// <summary>Computes a period's state and its changes since the export. Pure: no database, no clock.</summary>
public static class PeriodEvaluator
{
    /// <param name="period">The period.</param>
    /// <param name="today">Today's date, in the server's time zone.</param>
    /// <param name="invoices">The approved invoices dated in the period.</param>
    /// <param name="pendingCount">Documents and invoices of the period still waiting for review.</param>
    /// <param name="record">The period's record, if it was ever exported or marked.</param>
    public static PeriodEvaluation Evaluate(PeriodSpan period, DateOnly today,
        IReadOnlyCollection<CountedInvoice> invoices, int pendingCount, ReportingPeriod? record)
    {
        if (record?.ExportedAt is { } exportedAt)
        {
            var exportedState = record.SentAt is null ? PeriodState.AwaitingSend : PeriodState.Sent;
            return new PeriodEvaluation(exportedState, ChangesSince(exportedAt, record.ExportedInvoices, invoices));
        }

        // Never exported (including every period of users from before R2.2): computed from the invoices.
        var ended = today > period.End;
        var state = (ended, invoices.Count, pendingCount) switch
        {
            (true, 0, 0) => PeriodState.NoInvoices,
            (true, _, 0) => PeriodState.Ready,
            _ => PeriodState.Open,
        };
        return new PeriodEvaluation(state, []);
    }

    /// <summary>
    /// Added: approved now, not exported. Deleted: exported, no longer an approved invoice of the period
    /// (deleted, or its date moved out). Fixed: in both, and edited after the export or its amounts differ.
    /// </summary>
    public static IReadOnlyList<PeriodChange> ChangesSince(DateTime exportedAt,
        IEnumerable<ReportingPeriodExportedInvoice> exported, IReadOnlyCollection<CountedInvoice> current)
    {
        var before = exported.ToDictionary(e => e.InvoiceId);
        var changes = new List<PeriodChange>();

        foreach (var invoice in current.OrderBy(i => i.InvoiceId))
        {
            if (!before.Remove(invoice.InvoiceId, out var old))
                changes.Add(new PeriodChange(PeriodChangeKind.Added, invoice.InvoiceId, null, invoice.Total, null, invoice.Vat));
            else if (invoice.UpdatedAt > exportedAt || invoice.Total != old.Total || invoice.Vat != old.Vat)
                changes.Add(new PeriodChange(PeriodChangeKind.Fixed, invoice.InvoiceId, old.Total, invoice.Total, old.Vat, invoice.Vat));
        }

        changes.AddRange(before.Values.OrderBy(e => e.InvoiceId)
            .Select(e => new PeriodChange(PeriodChangeKind.Deleted, e.InvoiceId, e.Total, null, e.Vat, null)));
        return changes;
    }
}
