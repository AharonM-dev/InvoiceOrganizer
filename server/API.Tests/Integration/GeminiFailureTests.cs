using System.Net;
using System.Text;
using API.Constants;
using API.DTOs.Documents;
using API.Entities;
using API.Services.Extraction;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Http;
using Microsoft.Extensions.Http.Resilience;

namespace API.Tests.Integration;

/// <summary>
/// The API with <c>Extraction:Provider</c> = Gemini, where a fake handler stands in for the Gemini API (never the
/// network) and answers every request with <see cref="Status"/>. Retries wait no time, so a transient status fails
/// after its retries at once.
/// </summary>
public sealed class FailingGeminiFactory : DemoApiFactory
{
    public FailingGeminiFactory() : this(new StatusHandler()) { }

    private FailingGeminiFactory(StatusHandler handler) : base(
        new Dictionary<string, string?>
        {
            ["Extraction:Provider"] = "Gemini",
            ["Gemini:ApiKey"] = "fake-key-for-tests",
            ["Gemini:BaseUrl"] = "https://gemini.test/v1beta/",
        },
        services: s =>
        {
            s.ConfigureAll<HttpClientFactoryOptions>(o => o.HttpMessageHandlerBuilderActions.Add(b => b.PrimaryHandler = handler));
            s.PostConfigureAll<HttpStandardResilienceOptions>(o => o.Retry.Delay = TimeSpan.Zero);
        }) => Handler = handler;

    public StatusHandler Handler { get; }

    public sealed class StatusHandler : HttpMessageHandler
    {
        public HttpStatusCode Status { get; set; } = HttpStatusCode.ServiceUnavailable;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(Status)
            {
                Content = new StringContent("{\"error\":{\"message\":\"x\"}}", Encoding.UTF8, "application/json"),
            });
    }
}

/// <summary>What a document stores when Gemini answers with an error, after the resilience handler's retries (T-8 k, l).</summary>
public class GeminiFailureTests(FailingGeminiFactory factory) : IClassFixture<FailingGeminiFactory>
{
    [Theory]
    [InlineData(HttpStatusCode.RequestTimeout, FailureCodes.ServiceUnavailable, InvoiceExtractionException.ServiceUnavailableUserMessage)]
    [InlineData(HttpStatusCode.TooManyRequests, FailureCodes.ServiceUnavailable, InvoiceExtractionException.ServiceUnavailableUserMessage)]
    [InlineData(HttpStatusCode.ServiceUnavailable, FailureCodes.ServiceUnavailable, InvoiceExtractionException.ServiceUnavailableUserMessage)]
    [InlineData(HttpStatusCode.BadRequest, FailureCodes.Unreadable, InvoiceExtractionException.DefaultUserMessage)]
    public async Task A_gemini_error_stores_its_code_and_message(HttpStatusCode status, string code, string message)
    {
        // The tests of one class run one at a time, so each sets the status for its own upload.
        factory.Handler.Status = status;
        var user = await factory.RegisterUserAsync("gemini");
        var id = await user.UploadAsync();

        var failed = await WaitForFailedAsync(id);

        Assert.Equal((code, message), (failed.FailureCode, failed.ProcessingError));
    }

    private async Task<UploadedDocument> WaitForFailedAsync(int id)
    {
        var deadline = DateTime.UtcNow.AddSeconds(15);
        while (DateTime.UtcNow < deadline)
        {
            var document = await factory.WithDbAsync(db => db.UploadedDocuments.AsNoTracking().SingleAsync(d => d.Id == id));
            if (document.OcrStatus == OcrStatuses.Failed)
                return document;
            await Task.Delay(50);
        }
        throw new TimeoutException($"Document {id} did not fail.");
    }
}
