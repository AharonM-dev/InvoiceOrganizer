using API.Entities;

namespace API.DTOs;

/// <summary>
/// Supplier as returned by the API. UserId and the Invoices navigation are
/// intentionally excluded (no ownership leak, no circular references).
/// </summary>
public class SupplierDto
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;

    /// <summary>9 digits (leading zeros kept), or null when unknown.</summary>
    public string? TaxId { get; set; }

    public DealerType? DealerType { get; set; }
    public int? DefaultCategoryId { get; set; }
    public string? ContactEmail { get; set; }
    public string? PhoneNumber { get; set; }
    public string? Address { get; set; }
}
