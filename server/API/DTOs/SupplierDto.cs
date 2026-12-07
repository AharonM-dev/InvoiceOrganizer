namespace API.DTOs;

/// <summary>
/// Supplier as returned by the API. UserId and the Invoices navigation are
/// intentionally excluded (no ownership leak, no circular references).
/// </summary>
public class SupplierDto
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public int SupNum { get; set; }
    public string? ContactEmail { get; set; }
    public string? PhoneNumber { get; set; }
    public string? Address { get; set; }
}
