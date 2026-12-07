namespace API.Services.Extraction.Gemini;

public class GeminiOptions
{
    public const string SectionName = "Gemini";

    /// <summary>Set only via user-secrets / environment: <c>dotnet user-secrets set "Gemini:ApiKey" "..."</c>.</summary>
    public string ApiKey { get; set; } = string.Empty;

    /// <summary>A "Flash" model id, e.g. <c>gemini-3.8-flash</c>.</summary>
    public string Model { get; set; } = "gemini-3.8-flash";

    public string BaseUrl { get; set; } = "https://generativelanguage.googleapis.com/v1beta/";

    /// <summary>Timeout of a single HTTP attempt. Document understanding can take a while.</summary>
    public int AttemptTimeoutSeconds { get; set; } = 60;

    /// <summary>Overall timeout across all retries.</summary>
    public int TotalTimeoutSeconds { get; set; } = 180;
}
