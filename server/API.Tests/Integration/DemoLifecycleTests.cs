using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using API.Controllers;
using API.DTOs;
using API.Services.Demo;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Http;

namespace API.Tests.Integration;

/// <summary>
/// What happens around a demo account: the cleanup after 24 hours (G4-04), tokens of deleted accounts, the
/// Fake-only guard for demo uploads (D-19) and a seed that fails halfway.
/// </summary>
public class DemoLifecycleTests(DemoApiFactory factory) : IClassFixture<DemoApiFactory>
{
    [Fact]
    public async Task Cleanup_deletes_only_demo_accounts_older_than_24_hours_with_their_files()
    {
        var (expired, expiredClient) = await factory.CreateDemoAsync();
        var (recent, _) = await factory.CreateDemoAsync();
        var regular = await factory.RegisterUserAsync("regular");
        var oldRegular = await factory.RegisterUserAsync("old-regular");

        var now = DateTime.UtcNow;
        await factory.WithDbAsync(async db =>
        {
            await db.Users.Where(u => u.Id == expired.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.CreatedAt, now.AddHours(-25)));
            await db.Users.Where(u => u.Id == recent.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.CreatedAt, now.AddHours(-23)));
            await db.Users.Where(u => u.Id == oldRegular.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.CreatedAt, now.AddDays(-30)));
            await db.Users.Where(u => u.Id == regular.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.CreatedAt, (DateTime?)null));
        });
        var expiredFiles = await FilesOfAsync(expired.Id);
        var recentFiles = await FilesOfAsync(recent.Id);
        Assert.Equal(3, expiredFiles.Count);
        Assert.All(expiredFiles, f => Assert.True(File.Exists(f)));

        int deleted;
        using (var scope = factory.Services.CreateScope())
            deleted = await scope.ServiceProvider.GetRequiredService<DemoAccountCleaner>().DeleteExpiredAsync();

        Assert.Equal(1, deleted);
        var left = await factory.WithDbAsync(async db => new[]
        {
            await db.Users.CountAsync(u => u.Id == expired.Id),
            await db.Invoices.CountAsync(i => i.UserId == expired.Id),
            await db.Suppliers.CountAsync(s => s.UserId == expired.Id),
            await db.Categories.CountAsync(c => c.UserId == expired.Id),
            await db.UploadedDocuments.CountAsync(d => d.UserId == expired.Id),
            await db.ReportingPeriods.CountAsync(p => p.UserId == expired.Id),
        });
        Assert.All(left, count => Assert.Equal(0, count));
        Assert.All(expiredFiles, f => Assert.False(File.Exists(f)));

        // The younger demo account and every regular account stay, with their files.
        var kept = await factory.WithDbAsync(db => db.Users.Where(u => u.Id == recent.Id || u.Id == regular.Id || u.Id == oldRegular.Id).CountAsync());
        Assert.Equal(3, kept);
        Assert.All(recentFiles, f => Assert.True(File.Exists(f)));
        Assert.Equal(3, await factory.WithDbAsync(db => db.UploadedDocuments.CountAsync(d => d.UserId == recent.Id)));

        // The deleted demo account's token is now refused, on reads and on uploads.
        Assert.Equal(HttpStatusCode.Unauthorized, (await expiredClient.GetAsync("/api/account/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await UploadAsync(expiredClient)).StatusCode);
    }

    [Fact]
    public async Task A_deleted_users_token_gets_401()
    {
        var user = await factory.RegisterUserAsync("deleted");
        var delete = await user.Client.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/account")
        {
            Content = JsonContent.Create(new DeleteAccountRequest(user.Email))
        });
        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);

        // The token is still signed and unexpired; the account behind it is gone.
        Assert.Equal(HttpStatusCode.Unauthorized, (await user.Client.GetAsync("/api/account/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await user.Client.GetAsync("/api/periods")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await UploadAsync(user.Client)).StatusCode);
        Assert.Equal(0, await factory.WithDbAsync(db => db.UploadedDocuments.CountAsync(d => d.UserId == user.Id)));
    }

    [Fact]
    public async Task A_seed_that_fails_halfway_leaves_no_user_and_no_files()
    {
        // Only the first demo file is there, so the seed fails after the user, invoices and first copy are written.
        var assets = Path.Combine(Path.GetTempPath(), "invoice-organizer-tests", "assets-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(assets);
        var first = DemoAccountService.WaitingDocuments[0].File;
        File.Copy(Path.Combine(AppContext.BaseDirectory, "DemoAssets", first), Path.Combine(assets, first));
        try
        {
            using var failing = new DemoApiFactory(new Dictionary<string, string?> { ["Demo:AssetsPath"] = assets });

            var response = await failing.CreateClient().PostAsync("/api/account/demo", null);

            Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
            var rows = await failing.WithDbAsync(async db => new[]
            {
                await db.Users.CountAsync(),
                await db.Categories.CountAsync(c => c.UserId != ""),
                await db.Suppliers.CountAsync(),
                await db.Invoices.CountAsync(),
                await db.UploadedDocuments.CountAsync(),
                await db.ReportingPeriods.CountAsync(),
            });
            Assert.All(rows, count => Assert.Equal(0, count));
            Assert.Empty(Directory.EnumerateFiles(failing.WebRoot, "*", SearchOption.AllDirectories));
        }
        finally
        {
            Directory.Delete(assets, recursive: true);
        }
    }

    private Task<List<string>> FilesOfAsync(string userId) =>
        factory.WithDbAsync(async db => (await db.UploadedDocuments.Where(d => d.UserId == userId).Select(d => d.FilePath).ToListAsync())
            .Select(p => Path.Combine(factory.WebRoot, p))
            .ToList());

    private static Task<HttpResponseMessage> UploadAsync(HttpClient client)
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes($"fake document {Guid.NewGuid()}"));
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        form.Add(file, "file", "invoice.png");
        return client.PostAsync("/api/upload", form);
    }
}

/// <summary>D-19: with Gemini configured, a demo user's upload is still read by the Fake extractor; no request leaves.</summary>
public class DemoExtractionGuardTests
{
    [Fact]
    public async Task A_demo_upload_goes_to_the_Fake_extractor_while_the_provider_is_Gemini()
    {
        var gemini = new CountingHandler(
            File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Samples", "generate-content-response.json")));
        using var factory = new DemoApiFactory(
            new Dictionary<string, string?>
            {
                ["Extraction:Provider"] = "Gemini",
                ["Gemini:ApiKey"] = "fake-key-for-tests",
                ["Gemini:BaseUrl"] = "https://gemini.test/v1beta/",
            },
            services: s => s.ConfigureAll<HttpClientFactoryOptions>(o =>
                o.HttpMessageHandlerBuilderActions.Add(b => b.PrimaryHandler = gemini)));

        var (demo, demoClient) = await factory.CreateDemoAsync();
        var demoUser = new TestUser(demo.Id, demo.Email, "", demoClient);
        var demoDraft = await demoUser.WaitForDraftAsync(await demoUser.UploadAsync());

        Assert.StartsWith("DEMO-", demoDraft.InvoiceNumber);
        Assert.Equal(0, gemini.Calls);

        // The same setup sends a regular user's upload to Gemini (here the fake handler), so the guard is what kept
        // the demo upload away from it.
        var regular = await factory.RegisterUserAsync("regular");
        var regularDraft = await regular.WaitForDraftAsync(await regular.UploadAsync());

        Assert.Equal("INV-2026-00417", regularDraft.InvoiceNumber);
        Assert.Equal(1, gemini.Calls);
    }

    /// <summary>Stands in for the Gemini API: answers with the recorded response and counts the calls.</summary>
    private sealed class CountingHandler(string responseBody) : HttpMessageHandler
    {
        private int _calls;
        public int Calls => _calls;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref _calls);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(responseBody, Encoding.UTF8, "application/json"),
            });
        }
    }
}
