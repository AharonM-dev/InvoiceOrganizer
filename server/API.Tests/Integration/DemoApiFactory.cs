using System.Net.Http.Headers;
using System.Net.Http.Json;
using API.DTOs;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace API.Tests.Integration;

/// <summary>
/// <see cref="ApiFactory"/> for the demo tests: extra settings on top of the test ones, an optional fixed clock
/// and optional extra services. The default lifts the demo rate limit, so a test class can create many accounts.
/// </summary>
public class DemoApiFactory : ApiFactory
{
    private readonly IReadOnlyDictionary<string, string?>? settings;
    private readonly TimeProvider? time;
    private readonly Action<IServiceCollection>? services;

    // xUnit needs exactly one public constructor on a class fixture.
    public DemoApiFactory() { }

    internal DemoApiFactory(IReadOnlyDictionary<string, string?>? settings = null, TimeProvider? time = null,
        Action<IServiceCollection>? services = null)
    {
        this.settings = settings;
        this.time = time;
        this.services = services;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);

        var all = new Dictionary<string, string?> { ["Demo:RateLimitPermits"] = "1000" };
        foreach (var (key, value) in settings ?? new Dictionary<string, string?>())
            all[key] = value;
        // Added after the base settings, so these win.
        builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(all));
        // Program.cs reads Extraction:Provider while it builds the app, before the configuration above applies.
        foreach (var (key, value) in all)
            builder.UseSetting(key, value);

        builder.ConfigureServices(s =>
        {
            if (time is not null)
            {
                s.RemoveAll<TimeProvider>();
                s.AddSingleton(time);
            }
            services?.Invoke(s);
        });
    }

    /// <summary>Calls <c>POST api/account/demo</c> from a new client, signed in with the returned token.</summary>
    public async Task<(UserDto User, HttpClient Client)> CreateDemoAsync()
    {
        var client = CreateClient();
        var response = await client.PostAsync("/api/account/demo", null);
        response.EnsureSuccessStatusCode();
        var user = (await response.Content.ReadFromJsonAsync<UserDto>())!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", user.Token);
        return (user, client);
    }
}

/// <summary>A clock stopped at one local moment, in UTC so "today" is the same everywhere.</summary>
public sealed class FixedTimeProvider(DateTimeOffset now) : TimeProvider
{
    public override DateTimeOffset GetUtcNow() => now;

    public override TimeZoneInfo LocalTimeZone => TimeZoneInfo.Utc;
}
