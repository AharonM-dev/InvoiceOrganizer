using API.Entities;

namespace API.Services.Invoices;

/// <summary>
/// The user-editable part of an invoice, shared by every way of saving one: the review screen
/// (<c>POST api/ocr/validate</c>), manual entry (<c>POST api/invoices</c>) and editing (<c>PUT api/invoices/{id}</c>).
/// Validated by <see cref="InvoiceInputValidator"/>, written by <see cref="ApplyTo"/>.
/// </summary>
public sealed class InvoiceInput
{
    public string? InvoiceNumber { get; init; }
    public DateOnly? InvoiceDate { get; init; }
    public DocumentType? DocumentType { get; init; }
    public int? CategoryId { get; init; }
    public decimal? Subtotal { get; init; }
    public decimal? VatAmount { get; init; }
    public decimal? Total { get; init; }
    public string? Currency { get; init; }
    public string? AllocationNumber { get; init; }
    public DateOnly? DueDate { get; init; }
    public bool IsPaid { get; init; }
    public IReadOnlyList<InvoiceLineInput> Items { get; init; } = [];

    /// <summary>Every category id the input refers to (default and per line), for the ownership check.</summary>
    public IEnumerable<int> CategoryIds() =>
        Items.Where(i => i.CategoryId.HasValue).Select(i => i.CategoryId!.Value)
            .Concat(CategoryId.HasValue ? [CategoryId.Value] : []);

    /// <summary>
    /// Writes the input to <paramref name="invoice"/>: header fields, the lines (replaced, not merged)
    /// and <see cref="Invoice.ItemsTotal"/>. Call only after <see cref="InvoiceInputValidator"/> passed.
    /// Supplier, owner, status and file are set by the caller.
    /// </summary>
    public void ApplyTo(Invoice invoice)
    {
        invoice.InvoiceNumber = InvoiceNumber!.Trim();
        invoice.InvoiceDate = InvoiceDate!.Value;
        invoice.DocumentType = DocumentType;
        invoice.CategoryId = CategoryId;
        invoice.Subtotal = Subtotal;
        invoice.VatAmount = VatAmount;
        invoice.Total = Total;
        invoice.Currency = NormalizeCurrency(Currency);
        invoice.AllocationNumber = string.IsNullOrWhiteSpace(AllocationNumber) ? null : AllocationNumber.Trim();
        invoice.DueDate = DueDate;
        invoice.IsPaid = IsPaid;

        // Replacing the collection deletes the old rows (they are required dependents of the invoice).
        invoice.Items.Clear();
        foreach (var line in Items)
        {
            invoice.Items.Add(new InvoiceItem
            {
                Name = line.Name!.Trim(),
                Price = line.UnitPrice!.Value,
                Quantity = line.Quantity!.Value,
                CategoryId = line.CategoryId,
            });
        }

        invoice.ReCalculateItemsTotal();
    }

    public static string NormalizeCurrency(string? currency) =>
        string.IsNullOrWhiteSpace(currency) ? Invoice.DefaultCurrency : currency.Trim().ToUpperInvariant();
}

public sealed class InvoiceLineInput
{
    public string? Name { get; init; }

    /// <summary>Price of one unit.</summary>
    public decimal? UnitPrice { get; init; }

    public decimal? Quantity { get; init; }

    /// <summary>Null: the line uses the invoice's default category.</summary>
    public int? CategoryId { get; init; }
}
