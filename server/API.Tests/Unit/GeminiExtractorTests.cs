using System.Net;
using System.Text;
using API.Services.Extraction;
using API.Tests.Infrastructure;
using API.Services.Extraction.Gemini;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace API.Tests.Unit;

/// <summary>
/// Gemini integration without the network: a recorded, fictitious <c>generateContent</c> response
/// (Samples/generate-content-response.json) served through a fake <see cref="HttpMessageHandler"/>.
/// </summary>
public class GeminiExtractorTests
{
    private const string FakeApiKey = "fake-key-for-tests";

    private static readonly string RecordedResponse =
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Samples", "generate-content-response.json"));

    [Fact]
    public void Parser_maps_the_recorded_response()
    {
        var data = GeminiResponseParser.Parse(RecordedResponse);

        Assert.Equal("INV-2026-00417", data.InvoiceNumber);
        Assert.Equal(new DateOnly(2026, 11, 24), data.InvoiceDate);
        Assert.Equal("123456782", data.SupplierTaxId);
        Assert.Equal("ILS", data.Currency);
        Assert.Equal(157.70m, data.Subtotal);
        Assert.Equal(28.39m, data.VatAmount);
        Assert.Equal(186.09m, data.Total);

        Assert.Equal(3, data.Items.Count);
        Assert.Equal((2m, 17.5m), (data.Items[0].Quantity, data.Items[0].UnitPrice));
        // A fractional quantity (0.75 kg) is kept as printed, with no warning.
        Assert.Equal((0.75m, 64.00m), (data.Items[1].Quantity, data.Items[1].UnitPrice));
        Assert.Equal((3m, 24.9m), (data.Items[2].Quantity, data.Items[2].UnitPrice));
        Assert.Empty(data.Warnings);

        // The fixture is internally consistent, so validation adds nothing.
        Assert.Empty(ExtractedDataValidator.Validate(data, new DateOnly(2026, 12, 8), TestRules.Allocation));
    }

    [Fact]
    public async Task Extractor_posts_to_generateContent_with_the_key_in_a_header()
    {
        var handler = new RecordingHandler(HttpStatusCode.OK, RecordedResponse);
        var extractor = CreateExtractor(handler);

        var data = await extractor.ExtractAsync([1, 2, 3], "application/pdf", CancellationToken.None);

        Assert.Equal("INV-2026-00417", data.InvoiceNumber);
        var request = Assert.Single(handler.Requests);
        Assert.Equal(HttpMethod.Post, request.Method);
        Assert.Equal("https://gemini.test/v1beta/models/test-model:generateContent", request.Uri);
        Assert.Equal(FakeApiKey, request.ApiKey);
        Assert.DoesNotContain(FakeApiKey, request.Uri);
        Assert.Contains("application/pdf", request.Body);
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest, "{\"error\":{\"message\":\"bad request\"}}")]
    [InlineData(HttpStatusCode.OK, "{\"promptFeedback\":{\"blockReason\":\"SAFETY\"}}")]
    [InlineData(HttpStatusCode.OK, "{\"candidates\":[{\"finishReason\":\"MAX_TOKENS\",\"content\":{\"parts\":[{\"text\":\"{\"}]}}]}")]
    [InlineData(HttpStatusCode.OK, "not json")]
    public async Task Failed_or_unusable_responses_become_an_InvoiceExtractionException(HttpStatusCode status, string body)
    {
        var extractor = CreateExtractor(new RecordingHandler(status, body));

        var ex = await Assert.ThrowsAsync<InvoiceExtractionException>(
            () => extractor.ExtractAsync([1, 2, 3], "image/png", CancellationToken.None));

        // The user-facing message never includes provider internals.
        Assert.Equal(InvoiceExtractionException.DefaultUserMessage, ex.UserMessage);
    }

    [Fact]
    public async Task Unsupported_file_types_are_rejected_before_any_request()
    {
        var handler = new RecordingHandler(HttpStatusCode.OK, RecordedResponse);

        await Assert.ThrowsAsync<InvoiceExtractionException>(
            () => CreateExtractor(handler).ExtractAsync([1], "image/tiff", CancellationToken.None));

        Assert.Empty(handler.Requests);
    }

    private static GeminiInvoiceExtractor CreateExtractor(HttpMessageHandler handler) =>
        new(new HttpClient(handler) { BaseAddress = new Uri("https://gemini.test/v1beta/") },
            Options.Create(new GeminiOptions { ApiKey = FakeApiKey, Model = "test-model" }),
            NullLogger<GeminiInvoiceExtractor>.Instance);

    private sealed record CapturedRequest(HttpMethod Method, string Uri, string? ApiKey, string Body);

    private sealed class RecordingHandler(HttpStatusCode status, string responseBody) : HttpMessageHandler
    {
        public List<CapturedRequest> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            request.Headers.TryGetValues("x-goog-api-key", out var keys);
            Requests.Add(new CapturedRequest(
                request.Method,
                request.RequestUri!.ToString(),
                keys?.SingleOrDefault(),
                request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct)));

            return new HttpResponseMessage(status) { Content = new StringContent(responseBody, Encoding.UTF8, "application/json") };
        }
    }
}
