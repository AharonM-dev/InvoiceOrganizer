namespace API.Services.Demo;

/// <summary>Demo accounts (<c>POST api/account/demo</c>), from the <c>Demo</c> configuration section.</summary>
public class DemoOptions
{
    public const string SectionName = "Demo";

    /// <summary>Name of the rate-limiting policy on the demo endpoint.</summary>
    public const string RateLimitPolicy = "demo";

    /// <summary>How long a demo account lives; its token expires then too (G4-04: 24 hours).</summary>
    public TimeSpan Lifetime { get; set; } = TimeSpan.FromHours(24);

    /// <summary>Demo accounts one client IP may create per <see cref="RateLimitWindow"/>.</summary>
    public int RateLimitPermits { get; set; } = 5;

    public TimeSpan RateLimitWindow { get; set; } = TimeSpan.FromHours(1);

    /// <summary>How often the cleanup job looks for expired demo accounts.</summary>
    public TimeSpan CleanupInterval { get; set; } = TimeSpan.FromHours(1);

    /// <summary>Folder of the demo documents; empty means the <c>DemoAssets</c> folder next to the app.</summary>
    public string AssetsPath { get; set; } = string.Empty;

    public string ResolveAssetsPath() =>
        string.IsNullOrWhiteSpace(AssetsPath) ? Path.Combine(AppContext.BaseDirectory, "DemoAssets") : AssetsPath;
}
