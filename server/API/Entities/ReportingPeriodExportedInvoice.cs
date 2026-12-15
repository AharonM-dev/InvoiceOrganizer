namespace API.Entities;

/// <summary>
/// One invoice as it was exported with a period (G4-05a). No foreign key to the invoice:
/// an invoice deleted after the export must still show up as "deleted since the export".
/// </summary>
public class ReportingPeriodExportedInvoice
{
    public int Id { get; set; }

    public int ReportingPeriodId { get; set; }
    public virtual ReportingPeriod ReportingPeriod { get; set; } = null!;

    public int InvoiceId { get; set; }

    /// <summary>Amount including VAT, as exported.</summary>
    public decimal Total { get; set; }

    /// <summary>VAT as exported (0 when the document had none).</summary>
    public decimal Vat { get; set; }
}
