using API.Services.Extraction.Gemini;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace API.Services.Extraction;

public static class ExtractionServiceCollectionExtensions
{
    /// <summary>
    /// Registers the <see cref="IInvoiceExtractor"/> chosen by <c>Extraction:Provider</c>
    /// (<c>Fake</c> by default, or <c>Gemini</c>).
    /// </summary>
    public static IServiceCollection AddInvoiceExtraction(this IServiceCollection services, IConfiguration configuration)
    {
        var section = configuration.GetSection(ExtractionOptions.SectionName);
        services.Configure<ExtractionOptions>(section);
        services.TryAddSingleton(TimeProvider.System);

        // Always registered: demo accounts use it whatever the provider (D-19, OcrWorker).
        services.TryAddScoped<FakeInvoiceExtractor>();

        var provider = section[nameof(ExtractionOptions.Provider)];
        if (string.IsNullOrWhiteSpace(provider))
            provider = ExtractionProviders.Fake;

        if (provider.Equals(ExtractionProviders.Fake, StringComparison.OrdinalIgnoreCase))
        {
            services.AddScoped<IInvoiceExtractor>(sp => sp.GetRequiredService<FakeInvoiceExtractor>());
        }
        else if (provider.Equals(ExtractionProviders.Gemini, StringComparison.OrdinalIgnoreCase))
        {
            services.AddGeminiExtractor(configuration);
        }
        else
        {
            throw new InvalidOperationException(
                $"Unknown Extraction:Provider '{provider}'. Supported values: {ExtractionProviders.Fake}, {ExtractionProviders.Gemini}.");
        }

        return services;
    }

    private static void AddGeminiExtractor(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<GeminiOptions>()
            .Bind(configuration.GetSection(GeminiOptions.SectionName))
            .Validate(o => !string.IsNullOrWhiteSpace(o.ApiKey),
                "Gemini:ApiKey is required when Extraction:Provider is Gemini. " +
                "Set it with: dotnet user-secrets set \"Gemini:ApiKey\" \"<your key>\"")
            .Validate(o => !string.IsNullOrWhiteSpace(o.Model), "Gemini:Model is required.")
            .Validate(o => Uri.TryCreate(o.BaseUrl, UriKind.Absolute, out _), "Gemini:BaseUrl must be an absolute URL.")
            .ValidateOnStart();

        var gemini = configuration.GetSection(GeminiOptions.SectionName).Get<GeminiOptions>() ?? new GeminiOptions();
        var attemptTimeout = TimeSpan.FromSeconds(Math.Max(1, gemini.AttemptTimeoutSeconds));
        var totalTimeout = TimeSpan.FromSeconds(Math.Max(gemini.TotalTimeoutSeconds, gemini.AttemptTimeoutSeconds));

        services.AddHttpClient<GeminiInvoiceExtractor>((sp, client) =>
            {
                var options = sp.GetRequiredService<IOptions<GeminiOptions>>().Value;
                var baseUrl = options.BaseUrl.EndsWith('/') ? options.BaseUrl : options.BaseUrl + "/";
                client.BaseAddress = new Uri(baseUrl);
                // The resilience pipeline owns timeouts; keep HttpClient's own timeout out of the way.
                client.Timeout = Timeout.InfiniteTimeSpan;
            })
            .AddStandardResilienceHandler(o =>
            {
                // Retries 408/429/5xx and transient network errors with exponential backoff + jitter.
                o.AttemptTimeout.Timeout = attemptTimeout;
                o.TotalRequestTimeout.Timeout = totalTimeout;
                // The circuit breaker requires a sampling window of at least twice the attempt timeout.
                o.CircuitBreaker.SamplingDuration = attemptTimeout * 2;
            });

        services.AddTransient<IInvoiceExtractor>(sp => sp.GetRequiredService<GeminiInvoiceExtractor>());
    }
}
