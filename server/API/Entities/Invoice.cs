namespace API.Entities;

public class Invoice
{
    public int Id { get; set; }
    public string InvoiceNumber { get; set; } = string.Empty;
    public DateOnly InvoiceDate { get; set; }

    /// <summary>
    /// Stored path of the original file. Kept next to <see cref="UploadedDocumentId"/> because invoices
    /// saved before uploaded documents were tracked have a path but no document row.
    /// </summary>
    public string? FilePath { get; set; }

    /// <summary>The upload this invoice was created from; null for manual entries (and old rows without a match).</summary>
    public int? UploadedDocumentId { get; set; }
    public virtual UploadedDocument? UploadedDocument { get; set; }

    public int SupplierId { get; set; }
    public virtual Supplier Supplier { get; set; } = null!;

    public string UserId { get; set; } = string.Empty;
    public virtual Users User { get; set; } = null!;

    public InvoiceStatus Status { get; set; } = InvoiceStatus.Approved;

    /// <summary>Null when unknown (e.g. invoices saved before the field existed).</summary>
    public DocumentType? DocumentType { get; set; }

    /// <summary>The invoice's category: what the category breakdown groups by. Also the default for lines without one.</summary>
    public int? CategoryId { get; set; }
    public virtual Category? Category { get; set; }

    /// <summary>Amount before VAT, as printed on the document.</summary>
    public decimal? Subtotal { get; set; }

    /// <summary>VAT, as printed on the document.</summary>
    public decimal? VatAmount { get; set; }

    /// <summary>Amount including VAT, as printed on the document. What summed figures count (approved invoices only).</summary>
    public decimal? Total { get; set; }

    /// <summary>ISO 4217 code.</summary>
    public string Currency { get; set; } = DefaultCurrency;

    /// <summary>Israel Tax Authority allocation number (מספר הקצאה), as printed.</summary>
    public string? AllocationNumber { get; set; }

    public DateOnly? DueDate { get; set; }
    public bool IsPaid { get; set; }

    public virtual ICollection<InvoiceItem> Items { get; set; } = new List<InvoiceItem>();

    /// <summary>When the invoice was saved first (UTC). Stamped by <c>AppDbContext</c> on save.</summary>
    public DateTime CreatedAt { get; set; }

    /// <summary>When the invoice or one of its lines last changed (UTC). Stamped by <c>AppDbContext</c> on save;
    /// a change after a period's export marks that period as changed.</summary>
    public DateTime UpdatedAt { get; set; }

    /// <summary>
    /// Σ Price × Quantity of the lines, recomputed on every save. Summed figures do not read it: they use
    /// the document's <see cref="Total"/> (see <c>InvoiceAmounts</c>), falling back to this only when no total is known.
    /// </summary>
    public decimal ItemsTotal { get; private set; }

    public void ReCalculateItemsTotal()
    {
        ItemsTotal = Items.Sum(i => i.Price * i.Quantity);
    }

    public const string DefaultCurrency = "ILS";
}
