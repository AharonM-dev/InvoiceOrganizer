namespace API.Services.Extraction;

public class ExtractionOptions
{
    public const string SectionName = "Extraction";

    /// <summary>"Fake" (default, no key needed) or "Gemini".</summary>
    public string Provider { get; set; } = ExtractionProviders.Fake;

    /// <summary>Artificial latency of the Fake provider, so the async upload → SignalR flow is visible.</summary>
    public int FakeDelayMilliseconds { get; set; } = 1500;
}

public static class ExtractionProviders
{
    public const string Fake = "Fake";
    public const string Gemini = "Gemini";
}
