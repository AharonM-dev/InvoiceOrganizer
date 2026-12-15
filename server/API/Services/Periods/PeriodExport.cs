using API.Entities;
using API.Services.Invoices;

namespace API.Services.Periods;

/// <summary>
/// The snapshot an export keeps (spec §5.2): when the period was exported, and each approved invoice's amounts as
/// they were then, so a later change to one of them reads as "changed since the export". Shared by
/// <c>PeriodsController.Export</c> and the demo seed, so both record the same rows.
/// </summary>
public static class PeriodExport
{
    private static readonly Func<Invoice, decimal> TotalOf = InvoiceAmounts.Total.Compile();
    private static readonly Func<Invoice, decimal> VatOf = InvoiceAmounts.Vat.Compile();

    /// <summary>
    /// Records <paramref name="invoices"/> as exported at <paramref name="exportedAt"/> (UTC), replacing any earlier
    /// snapshot of the record. The invoices are the period's approved ones; their amounts follow
    /// <see cref="InvoiceAmounts"/>.
    /// </summary>
    public static void Snapshot(ReportingPeriod record, IEnumerable<Invoice> invoices, DateTime exportedAt)
    {
        record.ExportedAt = exportedAt;
        record.ExportedInvoices.Clear();
        foreach (var invoice in invoices)
            record.ExportedInvoices.Add(new ReportingPeriodExportedInvoice
            {
                InvoiceId = invoice.Id,
                Total = TotalOf(invoice),
                Vat = VatOf(invoice),
            });
    }
}
