using System.ComponentModel.DataAnnotations;
using API.Entities;

namespace API.DTOs;

/// <summary>
/// Request body for POST /api/suppliers and PUT /api/suppliers/{id}.
/// Accepts only the fields the client is permitted to set.
/// Id, UserId, User, and Invoices are intentionally excluded.
/// </summary>
public class SaveSupplierRequest
{
    [Required(ErrorMessage = "יש להזין שם ספק.")]
    [MaxLength(200)]
    public string Name { get; set; } = string.Empty;

    /// <summary>ח.פ / ע.מ: up to 9 digits (dashes and spaces ignored), stored left-padded to 9. Optional.</summary>
    [MaxLength(20)]
    public string? TaxId { get; set; }

    public DealerType? DealerType { get; set; }

    public int? DefaultCategoryId { get; set; }

    [EmailAddress]
    public string? ContactEmail { get; set; }

    public string? PhoneNumber { get; set; }

    public string? Address { get; set; }
}
