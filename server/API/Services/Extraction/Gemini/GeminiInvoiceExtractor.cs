using System.Net;
using System.Net.Http.Json;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using Microsoft.Extensions.Options;

namespace API.Services.Extraction.Gemini;

/// <summary>
/// Typed <see cref="HttpClient"/> for the Gemini REST API (<c>models/{model}:generateContent</c>).
/// BaseAddress, timeouts and the resilience pipeline are configured in
/// <see cref="ExtractionServiceCollectionExtensions"/>; tests can pass an HttpClient with a fake handler.
/// </summary>
public class GeminiInvoiceExtractor : IInvoiceExtractor
{
    private const int MaxLoggedErrorBodyLength = 500;

    private readonly HttpClient _http;
    private readonly GeminiOptions _options;
    private readonly ILogger<GeminiInvoiceExtractor> _logger;

    public GeminiInvoiceExtractor(HttpClient http, IOptions<GeminiOptions> options, ILogger<GeminiInvoiceExtractor> logger)
    {
        _http = http;
        _options = options.Value;
        _logger = logger;
    }

    public async Task<ExtractedData> ExtractAsync(byte[] file, string mimeType, CancellationToken ct)
    {
        if (!GeminiRequestFactory.SupportedMimeTypes.Contains(mimeType))
        {
            throw new InvoiceExtractionException(
                $"Mime type '{mimeType}' is not supported by Gemini.",
                FailureCodes.UnsupportedFile,
                "סוג הקובץ אינו נתמך בחילוץ האוטומטי. יש להעלות PDF, JPG או PNG.");
        }

        // The key goes in a header, never in the URL, so it cannot end up in request logs.
        using var request = new HttpRequestMessage(HttpMethod.Post, $"models/{Uri.EscapeDataString(_options.Model)}:generateContent")
        {
            Content = JsonContent.Create(GeminiRequestFactory.Build(file, mimeType))
        };
        request.Headers.Add("x-goog-api-key", _options.ApiKey);

        HttpResponseMessage response;
        try
        {
            response = await _http.SendAsync(request, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TimeoutException or Polly.ExecutionRejectedException ||
                                   (ex is OperationCanceledException && !ct.IsCancellationRequested))
        {
            // Network failure, resilience timeout or open circuit breaker, after retries.
            throw new InvoiceExtractionException(
                "Gemini request failed or timed out.",
                FailureCodes.ServiceUnavailable,
                InvoiceExtractionException.ServiceUnavailableUserMessage,
                ex);
        }

        using (response)
        {
            var body = await response.Content.ReadAsStringAsync(ct);

            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("Gemini returned {StatusCode}: {Body}",
                    (int)response.StatusCode, Truncate(body, MaxLoggedErrorBodyLength));
                var failureCode = FailureCodeOf(response.StatusCode);
                throw new InvoiceExtractionException($"Gemini returned HTTP {(int)response.StatusCode}.",
                    failureCode,
                    failureCode == FailureCodes.ServiceUnavailable ? InvoiceExtractionException.ServiceUnavailableUserMessage : null);
            }

            return GeminiResponseParser.Parse(body);
        }
    }

    /// <summary>
    /// A request timeout (408), too many requests (429) or a server error (5xx) is Gemini being unavailable, so
    /// retrying later may work (the resilience handler retries the same ones as transient); any other refusal
    /// (a bad request, a bad key) won't get better by retrying.
    /// </summary>
    private static string FailureCodeOf(HttpStatusCode status) =>
        status is HttpStatusCode.RequestTimeout or HttpStatusCode.TooManyRequests || (int)status >= 500
            ? FailureCodes.ServiceUnavailable
            : FailureCodes.Unreadable;

    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max] + "…";
}
