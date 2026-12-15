using System.Data.Common;
using API.Data;
using API.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace API.Tests.Integration;

/// <summary>
/// The cleanup job (<c>DemoCleanupService</c>): its first round runs at startup, so accounts that expired while the
/// API was down go at once, and a failed round doesn't stop the next one (T-8 i).
/// </summary>
public class DemoCleanupTests
{
    [Fact]
    public async Task An_account_that_expired_before_startup_is_deleted_in_the_first_round()
    {
        // The default interval (1 h): only the startup round can delete it within the test.
        using var factory = new SeededDemoFactory();
        _ = factory.Services;

        await WaitUntilGoneAsync(factory, SeededDemoFactory.ExpiredId);

        Assert.Equal(2, await factory.WithDbAsync(db =>
            db.Users.CountAsync(u => u.Id == SeededDemoFactory.RecentId || u.Id == SeededDemoFactory.RegularId)));
    }

    [Fact]
    public async Task A_round_that_throws_does_not_stop_the_next_one()
    {
        var failOnce = new FailFirstCleanupQuery();
        using var factory = new SeededDemoFactory(
            new Dictionary<string, string?> { ["Demo:CleanupInterval"] = "00:00:00.2" },
            s => s.ConfigureDbContext<AppDbContext>(o => o.AddInterceptors(failOnce)));
        _ = factory.Services;

        await WaitUntilGoneAsync(factory, SeededDemoFactory.ExpiredId);

        // The startup round threw; a later one deleted the account.
        Assert.Equal(1, failOnce.Failures);
    }

    private static async Task WaitUntilGoneAsync(DemoApiFactory factory, string userId)
    {
        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (DateTime.UtcNow < deadline)
        {
            if (!await factory.WithDbAsync(db => db.Users.AnyAsync(u => u.Id == userId)))
                return;
            await Task.Delay(50);
        }
        throw new TimeoutException($"User {userId} was not deleted.");
    }

    /// <summary>A demo account that expired before startup, a recent one and a regular one, there before the host starts.</summary>
    private sealed class SeededDemoFactory(
        IReadOnlyDictionary<string, string?>? settings = null, Action<IServiceCollection>? services = null)
        : DemoApiFactory(settings, services: services)
    {
        public const string ExpiredId = "expired-demo";
        public const string RecentId = "recent-demo";
        public const string RegularId = "old-regular";

        protected override void SeedBeforeStart(AppDbContext db)
        {
            var now = DateTime.UtcNow;
            db.Users.AddRange(
                new Users { Id = ExpiredId, Username = "demo", Email = "expired@demo.invalid", IsDemo = true, CreatedAt = now.AddHours(-25) },
                new Users { Id = RecentId, Username = "demo", Email = "recent@demo.invalid", IsDemo = true, CreatedAt = now.AddHours(-23) },
                new Users { Id = RegularId, Username = "regular", Email = "regular@test.invalid", CreatedAt = now.AddDays(-30) });
            db.SaveChanges();
        }
    }

    /// <summary>Fails the cleanup's query the first time it runs, as a database error would.</summary>
    private sealed class FailFirstCleanupQuery : DbCommandInterceptor
    {
        private int _failures;
        public int Failures => _failures;

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("\"IsDemo\"") && Interlocked.CompareExchange(ref _failures, 1, 0) == 0)
                throw new InvalidOperationException("Simulated database failure in the cleanup round.");
            return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }
    }
}
