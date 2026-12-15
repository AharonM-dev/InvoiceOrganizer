using System.ComponentModel.DataAnnotations;

namespace API.DTOs;

/// <summary>The query of <c>GET api/invoices/search</c>. Every part is optional, and they combine with AND.</summary>
public class InvoiceSearchQuery
{
    /// <summary>
    /// Text found in the supplier's name or the invoice number (Latin letters in any case). When it reads as a
    /// number (<c>1,234.50</c>), it also matches the invoice's amount to the agorot.
    /// </summary>
    public string? Q { get; set; }

    /// <summary>The first day of a reporting period under the user's setting (<c>api/periods</c>).</summary>
    public DateOnly? Period { get; set; }

    public int? SupplierId { get; set; }

    /// <summary>The invoice's own category.</summary>
    public int? CategoryId { get; set; }

    /// <summary>Only invoices with no category of their own, even when their lines have one.</summary>
    public bool NoCategory { get; set; }

    /// <summary>First invoice date, inclusive.</summary>
    public DateOnly? From { get; set; }

    /// <summary>Last invoice date, inclusive.</summary>
    public DateOnly? To { get; set; }

    /// <summary>How many rows to skip: 0, then <see cref="InvoiceSearchResultDto.NextOffset"/> for "עוד 20".</summary>
    [Range(0, int.MaxValue)]
    public int Offset { get; set; }
}

/// <summary>One page of matching invoices, and one summary over all of them.</summary>
public class InvoiceSearchResultDto
{
    /// <summary>Up to 20 rows, newest date first, then newest id. Both statuses are listed.</summary>
    public List<InvoiceSearchRowDto> Items { get; set; } = [];

    /// <summary>Every row that matches, on all pages.</summary>
    public int RowCount { get; set; }

    /// <summary>The offset that asks for the next 20; null on the last page.</summary>
    public int? NextOffset { get; set; }

    public InvoiceSearchSummaryDto Summary { get; set; } = new();
}

/// <summary>
/// Sums over every matching row, on the same basis as home (spec §5.1, <c>InvoiceAmounts</c>): approved invoices
/// only, the document's amounts including VAT, and no currency conversion.
/// </summary>
public class InvoiceSearchSummaryDto
{
    /// <summary>Approved invoices summed.</summary>
    public int Count { get; set; }

    public decimal Total { get; set; }
    public decimal PreVat { get; set; }
    public decimal Vat { get; set; }

    /// <summary>Rows listed but not summed: invoices still waiting for review.</summary>
    public int NotCounted { get; set; }
}

/// <summary>A list row with what the search screen shows and filters by.</summary>
public class InvoiceSearchRowDto : InvoiceListDto
{
    public int SupplierId { get; set; }
    public int? CategoryId { get; set; }
    public string? CategoryName { get; set; }
}
