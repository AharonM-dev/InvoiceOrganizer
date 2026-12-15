using API.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;

namespace API.Tests.Infrastructure;

/// <summary>
/// Runs the real API in memory: in-memory SQLite, the Fake extraction provider with no delay,
/// a test-only JWT key and a temporary web root for uploads. Needs no user-secrets, so it runs in CI.
/// </summary>
/// <remarks>
/// The type argument only has to live in the API assembly; the generated <c>Program</c> class is internal.
/// </remarks>
public class ApiFactory : WebApplicationFactory<AppDbContext>
{
    // Test-only signing key (TokenService requires at least 64 characters). Not used anywhere else.
    public const string TestTokenKey = "test-only-signing-key-for-integration-tests-0123456789-abcdefghijklmnopqrstuvwxyz";

    // A named, shared-cache in-memory database lives as long as at least one connection to it is open.
    // _keepAlive stays open for the factory's lifetime; each DbContext opens its own connection to the
    // same database, so the background OcrWorker and the request pipeline never share a connection object.
    private readonly string _connectionString =
        $"Data Source=invoice-tests-{Guid.NewGuid():N};Mode=Memory;Cache=Shared";
    private readonly SqliteConnection _keepAlive;

    public string WebRoot { get; } = Path.Combine(Path.GetTempPath(), "invoice-organizer-tests", Guid.NewGuid().ToString("N"));

    public ApiFactory()
    {
        _keepAlive = new SqliteConnection(_connectionString);
        _keepAlive.Open();
        Directory.CreateDirectory(WebRoot);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // Not "Development": no user-secrets, no appsettings.Development.json, no dev seed user.
        builder.UseEnvironment("Testing");
        builder.UseWebRoot(WebRoot);

        builder.ConfigureAppConfiguration((_, config) =>
        {
            config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["TokenKey"] = TestTokenKey,
                ["Extraction:Provider"] = "Fake",
                ["Extraction:FakeDelayMilliseconds"] = "0",
            });
        });

        builder.ConfigureServices(services =>
        {
            // Swap the file-based SQLite registration from Program.cs for the in-memory database.
            services.RemoveAll<DbContextOptions<AppDbContext>>();
            services.RemoveAll<IDbContextOptionsConfiguration<AppDbContext>>();
            services.AddDbContext<AppDbContext>(opt => opt.UseSqlite(_connectionString));
        });
    }

    protected override IHost CreateHost(IHostBuilder builder)
    {
        // Before the host starts: background jobs that run at startup (the demo cleanup) must find the schema, and
        // must not read the shared in-memory database while a migration writes it.
        using (var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_connectionString).Options))
        {
            db.Database.Migrate();
            SeedBeforeStart(db);
        }

        return base.CreateHost(builder);
    }

    /// <summary>Data that must be there when the host starts, before any background job runs.</summary>
    protected virtual void SeedBeforeStart(AppDbContext db) { }

    /// <summary>Runs <paramref name="action"/> against the test database in its own scope.</summary>
    public async Task WithDbAsync(Func<AppDbContext, Task> action)
    {
        using var scope = Services.CreateScope();
        await action(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    public async Task<T> WithDbAsync<T>(Func<AppDbContext, Task<T>> action)
    {
        using var scope = Services.CreateScope();
        return await action(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (!disposing) return;

        _keepAlive.Dispose();
        try
        {
            Directory.Delete(WebRoot, recursive: true);
        }
        catch (IOException)
        {
            // Best effort: a file still held by the OS only leaves a temp folder behind.
        }
    }
}
