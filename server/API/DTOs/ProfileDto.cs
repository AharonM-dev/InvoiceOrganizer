using System.ComponentModel.DataAnnotations;
using API.Entities;

namespace API.DTOs;

/// <summary>
/// Shape returned by GET /api/account/profile. Mirrors the fields that
/// actually live on the Users entity — no fabricated columns.
/// </summary>
public class ProfileDto
{
    public required string Id { get; set; }
    public required string Username { get; set; }
    public required string Email { get; set; }
    public decimal Budget { get; set; }

    /// <summary>Month or two months (VAT reporting).</summary>
    public ReportingPeriodLength ReportingPeriod { get; set; }
}

/// <summary>
/// PUT /api/account/profile payload: username, budget and reporting period.
/// Email is the login key and is intentionally left read-only via
/// this endpoint.
/// </summary>
public class UpdateProfileRequest
{
    [Required]
    [MinLength(1)]
    public string Username { get; set; } = "";

    [Range(0, double.MaxValue)]
    public decimal Budget { get; set; } = 0;

    /// <summary>Null keeps the current setting. Changing it keeps existing period records: only the ones
    /// whose span matches the new length apply.</summary>
    [EnumDataType(typeof(ReportingPeriodLength))]
    public ReportingPeriodLength? ReportingPeriod { get; set; }
}
