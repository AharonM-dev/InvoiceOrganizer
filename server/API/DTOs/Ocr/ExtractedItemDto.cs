namespace API.DTOs.Ocr;

public class ExtractedItemDto
{
    public string Name { get; set; } = string.Empty;

    /// <summary>Price of a single unit. Saved as <c>InvoiceItem.Price</c>.</summary>
    public decimal UnitPrice { get; set; }

    public int Quantity { get; set; } = 1;

    /// <summary>Line total as printed on the invoice, if any. Informational only:
    /// the saved invoice total is always Σ UnitPrice × Quantity.</summary>
    public decimal? LineTotal { get; set; }

    // Chosen by the user on the review screen from their categories.
    public int? CategoryId { get; set; }
}
