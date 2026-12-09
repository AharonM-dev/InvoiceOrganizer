namespace API.Entities;

public class Supplier
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// Israeli company / business number (ח.פ / ע.מ): digits only, left-padded to 9 digits so leading
    /// zeros survive. A string because it is an identifier, not a number to calculate with. Null when unknown.
    /// </summary>
    public string? TaxId { get; set; }

    /// <summary>Null when unknown.</summary>
    public DealerType? DealerType { get; set; }

    public int? DefaultCategoryId { get; set; }
    public virtual Category? DefaultCategory { get; set; }

    public string? ContactEmail { get; set; }
    public string? PhoneNumber { get; set; }
    public string? Address { get; set; }
    public string UserId { get; set; } = string.Empty;
    public virtual Users User { get; set; } = null!;
    public ICollection<Invoice> Invoices { get; set; } = new List<Invoice>();
}
