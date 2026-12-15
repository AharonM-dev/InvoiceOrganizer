using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace API.Services.Demo;

public static class DemoServiceCollectionExtensions
{
    /// <summary>
    /// Registers the demo accounts: the seed, the cleanup job and the rate limit on <c>POST api/account/demo</c>
    /// (<see cref="DemoOptions.RateLimitPolicy"/>). Needs <c>app.UseRateLimiter()</c>.
    /// </summary>
    public static IServiceCollection AddDemoAccounts(this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<DemoOptions>(configuration.GetSection(DemoOptions.SectionName));
        services.AddScoped<AccountDeletion>();
        services.AddScoped<DemoAccountService>();
        services.AddScoped<DemoAccountCleaner>();
        services.AddHostedService<DemoCleanupService>();

        services.AddRateLimiter(limiter =>
        {
            // Keyed on the connection's IP. Without forwarded headers, every client behind a reverse proxy
            // shares the proxy's IP, and so shares one limit.
            limiter.AddPolicy(DemoOptions.RateLimitPolicy, context =>
            {
                var demo = context.RequestServices.GetRequiredService<IOptions<DemoOptions>>().Value;
                return RateLimitPartition.GetFixedWindowLimiter(
                    context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = demo.RateLimitPermits,
                        Window = demo.RateLimitWindow,
                        QueueLimit = 0,
                    });
            });

            limiter.OnRejected = async (context, ct) =>
            {
                var response = context.HttpContext.Response;
                response.StatusCode = StatusCodes.Status429TooManyRequests;
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                    response.Headers.RetryAfter = ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString();

                await response.WriteAsJsonAsync(new ProblemDetails
                {
                    Status = StatusCodes.Status429TooManyRequests,
                    Title = "Too many demo accounts",
                    Detail = "נוצרו יותר מדי חשבונות הדגמה מהכתובת הזו. נסה שוב מאוחר יותר.",
                }, options: null, contentType: "application/problem+json", cancellationToken: ct);
            };
        });

        return services;
    }
}
