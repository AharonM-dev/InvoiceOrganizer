using API.Services.Invoices;

namespace API.Tests.Infrastructure;

/// <summary>The settings-based rules as <c>appsettings.json</c> has them, for unit tests that run without the host.</summary>
public static class TestRules
{
    /// <summary>The allocation-number schedule (spec §5.2a): ₪10,000 from 1.1.2026, ₪5,000 from 1.6.2026.</summary>
    public static AllocationNumberOptions Allocation => new()
    {
        Thresholds =
        [
            new() { From = new DateOnly(2026, 1, 1), PreVatAbove = 10_000m },
            new() { From = new DateOnly(2026, 6, 1), PreVatAbove = 5_000m },
        ],
    };
}
