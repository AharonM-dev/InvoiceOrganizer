using System.Text.Json.Serialization;

namespace API.Entities;

/// <summary>How long a user's reporting period is (G1-03): one month, or two months per bi-monthly VAT reporting.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<ReportingPeriodLength>))]
public enum ReportingPeriodLength
{
    Month,

    /// <summary>Two-month periods start in January, March, May, July, September and November.</summary>
    TwoMonths,
}

/// <summary>
/// What the user did with one period: when it was exported and when it was marked as sent to the
/// accountant (spec §5.2). A period with no row was never exported; its state is computed from its invoices.
/// </summary>
/// <remarks>
/// Keyed by its exact span, so switching between month and two months keeps the rows: only the ones
/// whose span matches the current setting apply, and the others apply again if the user switches back.
/// </remarks>
public class ReportingPeriod
{
    public int Id { get; set; }

    public string UserId { get; set; } = string.Empty;
    public virtual Users User { get; set; } = null!;

    /// <summary>First day of the period.</summary>
    public DateOnly Start { get; set; }

    /// <summary>Last day of the period (inclusive).</summary>
    public DateOnly End { get; set; }

    /// <summary>When the file was last exported (UTC); null if never.</summary>
    public DateTime? ExportedAt { get; set; }

    /// <summary>The day the user says the file was sent to the accountant; editable, null if not marked.</summary>
    public DateOnly? SentAt { get; set; }

    /// <summary>The sending before the last re-export, kept as a note ("נשלחה קודם ב־…").</summary>
    public DateOnly? PreviousSentAt { get; set; }

    /// <summary>The invoices as they were at the last export, to tell what changed since.</summary>
    public virtual ICollection<ReportingPeriodExportedInvoice> ExportedInvoices { get; set; } = new List<ReportingPeriodExportedInvoice>();
}
