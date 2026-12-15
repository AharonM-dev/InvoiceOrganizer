using System.Net;
using System.Net.Http.Json;
using API.Constants;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.Entities;
using API.Services.Extraction;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace API.Tests.Integration;

/// <summary>The API with an extractor each test scripts: it throws, or holds the document until released.</summary>
public sealed class ScriptedExtractorFactory : ApiFactory
{
    public ScriptedExtractor Extractor { get; } = new();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(services => services.AddSingleton<IInvoiceExtractor>(Extractor));
    }
}

public sealed class ScriptedExtractor : IInvoiceExtractor
{
    /// <summary>What the next extraction does.</summary>
    public Func<CancellationToken, Task<ExtractedData>> Next { get; set; } =
        _ => throw new InvalidOperationException("No script for this extraction.");

    public Task<ExtractedData> ExtractAsync(byte[] file, string mimeType, CancellationToken ct) => Next(ct);
}

/// <summary>The worker stores why extraction failed (T-5, D-22), and a retry clears it.</summary>
public class FailureCodeTests(ScriptedExtractorFactory factory) : IClassFixture<ScriptedExtractorFactory>
{
    private Task<UploadedDocument> DocumentAsync(int id) =>
        factory.WithDbAsync(db => db.UploadedDocuments.AsNoTracking().SingleAsync(d => d.Id == id));

    private async Task<UploadedDocument> WaitForStatusAsync(int id, string status)
    {
        var deadline = DateTime.UtcNow.AddSeconds(15);
        while (DateTime.UtcNow < deadline)
        {
            var document = await DocumentAsync(id);
            if (document.OcrStatus == status)
                return document;
            await Task.Delay(50);
        }
        throw new TimeoutException($"Document {id} did not reach {status}.");
    }

    private static Func<CancellationToken, Task<ExtractedData>> Throw(Exception ex) => _ => Task.FromException<ExtractedData>(ex);

    [Fact]
    public async Task An_extraction_failure_stores_its_code_and_the_waiting_list_shows_it()
    {
        factory.Extractor.Next = Throw(new InvoiceExtractionException("Gemini returned HTTP 429.", FailureCodes.ServiceUnavailable,
            InvoiceExtractionException.ServiceUnavailableUserMessage));
        var user = await factory.RegisterUserAsync("codes");
        var id = await user.UploadAsync();

        var failed = await WaitForStatusAsync(id, OcrStatuses.Failed);

        Assert.Equal((FailureCodes.ServiceUnavailable, InvoiceExtractionException.ServiceUnavailableUserMessage),
            (failed.FailureCode, failed.ProcessingError));
        Assert.Equal(FailureCodes.ServiceUnavailable, Assert.Single(await WaitingAsync(user)).FailureCode);
    }

    [Fact]
    public async Task Any_other_exception_stores_unreadable()
    {
        factory.Extractor.Next = Throw(new InvalidOperationException("A bug, not an extraction failure."));
        var user = await factory.RegisterUserAsync("codes");
        var id = await user.UploadAsync();

        var failed = await WaitForStatusAsync(id, OcrStatuses.Failed);

        Assert.Equal((FailureCodes.Unreadable, InvoiceExtractionException.DefaultUserMessage), (failed.FailureCode, failed.ProcessingError));
    }

    [Fact]
    public async Task A_retry_clears_the_code_and_a_later_failure_stores_its_own()
    {
        factory.Extractor.Next = Throw(new InvoiceExtractionException("Mime type not supported.", FailureCodes.UnsupportedFile, "סוג הקובץ אינו נתמך."));
        var user = await factory.RegisterUserAsync("codes");
        var id = await user.UploadAsync();
        await WaitForStatusAsync(id, OcrStatuses.Failed);

        // Hold the retried extraction, so the row can be read between the retry and the next result.
        var release = new TaskCompletionSource();
        var started = new TaskCompletionSource();
        factory.Extractor.Next = async ct =>
        {
            started.TrySetResult();
            await release.Task.WaitAsync(ct);
            throw new InvoiceExtractionException("Gemini returned HTTP 503.", FailureCodes.ServiceUnavailable);
        };

        Assert.Equal(HttpStatusCode.Accepted, (await user.Client.PostAsync($"/api/documents/{id}/retry", null)).StatusCode);
        await started.Task.WaitAsync(TimeSpan.FromSeconds(15));

        var retried = await DocumentAsync(id);
        Assert.Equal((OcrStatuses.Pending, (string?)null, (string?)null), (retried.OcrStatus, retried.FailureCode, retried.ProcessingError));
        Assert.Null(Assert.Single(await WaitingAsync(user)).FailureCode); // "reading"

        release.SetResult();
        Assert.Equal(FailureCodes.ServiceUnavailable, (await WaitForStatusAsync(id, OcrStatuses.Failed)).FailureCode);
    }

    [Fact]
    public async Task Another_users_failed_documents_are_never_shown()
    {
        factory.Extractor.Next = Throw(new InvoiceExtractionException("Gemini returned HTTP 500.", FailureCodes.ServiceUnavailable));
        var other = await factory.RegisterUserAsync("intruder");
        await WaitForStatusAsync(await other.UploadAsync(), OcrStatuses.Failed);
        var user = await factory.RegisterUserAsync("codes");

        Assert.Empty(await WaitingAsync(user));
    }

    private static async Task<List<WaitingItemDto>> WaitingAsync(TestUser user) =>
        (await user.Client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;
}
