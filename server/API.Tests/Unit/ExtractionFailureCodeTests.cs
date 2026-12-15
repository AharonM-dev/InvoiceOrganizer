using System.Net;
using System.Text;
using System.Text.Json;
using API.DTOs.Documents;
using API.Services.Extraction;
using API.Services.Extraction.Gemini;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace API.Tests.Unit;

/// <summary>Every extraction failure says why, as a code (T-5, D-22). Never the network: a fake handler answers.</summary>
public class ExtractionFailureCodeTests
{
    private static GeminiInvoiceExtractor Extractor(HttpMessageHandler handler) =>
        new(new HttpClient(handler) { BaseAddress = new Uri("https://gemini.test/v1beta/") },
            Options.Create(new GeminiOptions { ApiKey = "fake-key-for-tests", Model = "test-model" }),
            NullLogger<GeminiInvoiceExtractor>.Instance);

    private static Task<InvoiceExtractionException> FailureAsync(HttpMessageHandler handler, string mimeType = "image/png") =>
        Assert.ThrowsAsync<InvoiceExtractionException>(() => Extractor(handler).ExtractAsync([1, 2, 3], mimeType, CancellationToken.None));

    /// <summary>A response whose one candidate's text is <paramref name="text"/>.</summary>
    private static string Candidate(string text, string finishReason = "STOP") => JsonSerializer.Serialize(new
    {
        candidates = new[] { new { finishReason, content = new { parts = new[] { new { text } } } } },
    });

    [Fact]
    public async Task An_unsupported_file_type_is_unsupported_file()
    {
        var ex = await FailureAsync(new AnsweringHandler(HttpStatusCode.OK, "{}"), "text/plain");

        Assert.Equal(FailureCodes.UnsupportedFile, ex.FailureCode);
    }

    [Fact]
    public async Task A_network_failure_is_service_unavailable()
    {
        var ex = await FailureAsync(new ThrowingHandler());

        Assert.Equal(FailureCodes.ServiceUnavailable, ex.FailureCode);
    }

    [Theory]
    [InlineData(HttpStatusCode.TooManyRequests, FailureCodes.ServiceUnavailable)]
    [InlineData(HttpStatusCode.ServiceUnavailable, FailureCodes.ServiceUnavailable)]
    [InlineData(HttpStatusCode.InternalServerError, FailureCodes.ServiceUnavailable)]
    [InlineData(HttpStatusCode.BadRequest, FailureCodes.Unreadable)]
    [InlineData(HttpStatusCode.Forbidden, FailureCodes.Unreadable)]
    public async Task An_http_error_is_unavailable_only_when_retrying_later_may_work(HttpStatusCode status, string expected)
    {
        var ex = await FailureAsync(new AnsweringHandler(status, "{\"error\":{\"message\":\"x\"}}"));

        Assert.Equal(expected, ex.FailureCode);
        // The message the user sees is unchanged by the code (no wording in scope).
        Assert.Equal(InvoiceExtractionException.DefaultUserMessage, ex.UserMessage);
    }

    public static TheoryData<string> UnusableResponses() => new()
    {
        Candidate("[1, 2]"),                                            // not the invoice schema
        Candidate("null"),                                              // an empty payload
        "not json",                                                     // not JSON at all
        "{\"promptFeedback\":{\"blockReason\":\"SAFETY\"}}",            // blocked: no candidates
        Candidate("{", finishReason: "MAX_TOKENS"),                     // cut off
        Candidate(""),                                                  // an empty response
    };

    [Theory]
    [MemberData(nameof(UnusableResponses))]
    public async Task Every_unusable_response_is_unreadable(string body)
    {
        var ex = await FailureAsync(new AnsweringHandler(HttpStatusCode.OK, body));

        Assert.Equal(FailureCodes.Unreadable, ex.FailureCode);
    }

    private sealed class AnsweringHandler(HttpStatusCode status, string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") });
    }

    /// <summary>The network is down: every request fails as it would after the retries.</summary>
    private sealed class ThrowingHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            throw new HttpRequestException("No network in tests.");
    }
}
