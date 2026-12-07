namespace API.DTOs;

public class InvoiceDetailDto
{
    public int Id { get; set; }
    public string InvoiceNumber { get; set; } = string.Empty;
    public DateOnly InvoiceDate { get; set; }
    public decimal Total { get; set; }

    public int? SupplierId { get; set; }
    public string? SupplierName { get; set; }

    public string? FilePath { get; set; }

    public List<InvoiceItemDetailDto> Items { get; set; } = new();
}

public class InvoiceItemDetailDto
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public decimal Price { get; set; }
    public int Quantity { get; set; }
    public int CategoryId { get; set; }
}