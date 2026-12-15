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

    [Fact]
    public async Task A_network_failure_says_the_service_is_unavailable()
    {
        var ex = await FailureAsync(new ThrowingHandler());

        Assert.Equal(InvoiceExtractionException.ServiceUnavailableUserMessage, ex.UserMessage);
    }

    [Theory]
    [InlineData(HttpStatusCode.RequestTimeout)]      // 408: transient for the resilience handler too (T-8 l)
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.InternalServerError)]
    public async Task An_http_error_that_may_pass_later_is_service_unavailable_with_its_message(HttpStatusCode status)
    {
        var ex = await FailureAsync(new AnsweringHandler(status, "{\"error\":{\"message\":\"x\"}}"));

        // The same code and message as a network failure (T-8 k).
        Assert.Equal((FailureCodes.ServiceUnavailable, InvoiceExtractionException.ServiceUnavailableUserMessage),
            (ex.FailureCode, ex.UserMessage));
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest)]
    [InlineData(HttpStatusCode.Forbidden)]
    public async Task Any_other_http_error_is_unreadable_with_the_default_message(HttpStatusCode status)
    {
        var ex = await FailureAsync(new AnsweringHandler(status, "{\"error\":{\"message\":\"x\"}}"));

        Assert.Equal((FailureCodes.Unreadable, InvoiceExtractionException.DefaultUserMessage), (ex.FailureCode, ex.UserMessage));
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
