using API.Entities;
using API.Services.Periods;

namespace API.DTOs.Periods;

/// <summary>One reporting period and its state (spec §5.2). Wording is the client's: only codes and facts here.</summary>
public class PeriodDto
{
    public DateOnly Start { get; set; }

    /// <summary>Last day of the period (inclusive).</summary>
    public DateOnly End { get; set; }

    public PeriodState State { get; set; }

    /// <summary>Approved invoices dated in the period.</summary>
    public int InvoiceCount { get; set; }

    /// <summary>Documents and invoices of the period still waiting for review. A document with no
    /// extracted date counts in the period of its upload date.</summary>
    public int PendingCount { get; set; }

    /// <summary>When the file was last exported (UTC).</summary>
    public DateTime? ExportedAt { get; set; }

    public DateOnly? SentAt { get; set; }

    /// <summary>The sending before the last re-export, kept as a note.</summary>
    public DateOnly? PreviousSentAt { get; set; }

    /// <summary>An invoice was added, fixed or deleted since the export. Only an exported period can be changed.</summary>
    public bool Changed { get; set; }

    /// <summary>Σ of <see cref="PeriodChange.VatDifference"/> over <see cref="Changes"/>.</summary>
    public decimal VatDifference { get; set; }

    public IReadOnlyList<PeriodChange> Changes { get; set; } = [];
}

/// <summary>One row of the period file for the accountant (spec §5.1, G1-04): approved invoices only.</summary>
public class PeriodExportRowDto
{
    public int InvoiceId { get; set; }
    public string? SupplierName { get; set; }

    /// <summary>ח.פ. / ע.מ.</summary>
    public string? SupplierTaxId { get; set; }

    public string InvoiceNumber { get; set; } = string.Empty;
    public DateOnly InvoiceDate { get; set; }
    public DocumentType? DocumentType { get; set; }
    public decimal PreVat { get; set; }
    public decimal Vat { get; set; }

    /// <summary>Amount including VAT.</summary>
    public decimal Total { get; set; }

    public string? AllocationNumber { get; set; }
}

/// <summary>Result of an export: the period after it, the rows, and what was left out (G4-01 a).</summary>
public class PeriodExportDto
{
    public required PeriodDto Period { get; set; }
    public IReadOnlyList<PeriodExportRowDto> Rows { get; set; } = [];

    /// <summary>Items of the period still waiting for review, so not in the file. 0 for a period that was ready.</summary>
    public int PendingLeftOut { get; set; }
}

/// <summary><c>PUT api/periods/{start}/sent</c>: the day the file was sent; today when omitted.</summary>
public class MarkPeriodSentRequest
{
    public DateOnly? SentAt { get; set; }
}
