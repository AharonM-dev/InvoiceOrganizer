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

    /// <summary>When the account was created (UTC); null for accounts created before this was recorded.</summary>
    public DateTime? CreatedAt { get; set; }

    /// <summary>
    /// A demo account from <c>POST api/account/demo</c>: deleted with all its data once it is older than
    /// <c>Demo:Lifetime</c> (G4-04), and its documents always go to the Fake extractor (D-19).
    /// </summary>
    public bool IsDemo { get; set; }
}
