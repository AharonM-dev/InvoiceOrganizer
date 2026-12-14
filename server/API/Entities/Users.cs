using System;

namespace API.Entities;

public class Users
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public required string Username { get; set; }
    // Stored normalized (trimmed, lowercase); unique index in AppDbContext.
    public required string Email { get; set; }
    // ASP.NET Core Identity PasswordHasher format (PBKDF2, salt embedded in the hash).
    public string PasswordHash { get; set; } = string.Empty;
    public bool IsAdmin { get; set; } = false;
    public decimal MonthlyBudget { get; set; } = 0;

    /// <summary>Length of the reporting period: drives the period picker, totals, comparison and export.</summary>
    public ReportingPeriodLength ReportingPeriod { get; set; } = ReportingPeriodLength.Month;
}
