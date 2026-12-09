namespace API.Entities;

public class InvoiceItem
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;

    /// <summary>Price of one unit.</summary>
    public decimal Price { get; set; }

    /// <summary>Decimal, so 2.5 litres or 1.2 kg are kept as printed.</summary>
    public decimal Quantity { get; set; }

    /// <summary>Null means the line uses the invoice's default category (<see cref="Invoice.CategoryId"/>).</summary>
    public int? CategoryId { get; set; }
    public virtual Category? Category { get; set; }

    public int InvoiceId { get; set; }
    public virtual Invoice Invoice { get; set; } = null!;
}
