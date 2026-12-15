using API.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace API.Services.Demo;

/// <summary>Deletes demo accounts older than <see cref="DemoOptions.Lifetime"/> (G4-04), with all their data and files.</summary>
public class DemoAccountCleaner(AppDbContext db, AccountDeletion deletion, TimeProvider time,
    IOptions<DemoOptions> options, ILogger<DemoAccountCleaner> logger)
{
    /// <summary>Returns how many demo accounts were deleted. Regular accounts are never touched.</summary>
    public async Task<int> DeleteExpiredAsync(CancellationToken ct = default)
    {
        var cutoff = time.GetUtcNow().UtcDateTime - options.Value.Lifetime;
        var expired = await db.Users
            .Where(u => u.IsDemo && u.CreatedAt < cutoff)
            .Select(u => u.Id)
            .ToListAsync(ct);

        var deleted = 0;
        foreach (var userId in expired)
        {
            // The same path as DELETE api/account, one account per transaction.
            if (await deletion.DeleteAsync(userId, ct))
                deleted++;
        }

        if (deleted > 0)
            logger.LogInformation("Deleted {Count} expired demo accounts.", deleted);
        return deleted;
    }
}

/// <summary>
/// Runs <see cref="DemoAccountCleaner"/> once at startup, so accounts that expired while the API was down go at once,
/// then every <see cref="DemoOptions.CleanupInterval"/>. A failed round is logged and the next one runs on time.
/// </summary>
public class DemoCleanupService(IServiceScopeFactory scopeFactory, IOptions<DemoOptions> options, TimeProvider time,
    ILogger<DemoCleanupService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Off the startup path: the host goes on starting while the first round runs.
        await Task.Yield();

        using var timer = new PeriodicTimer(options.Value.CleanupInterval, time);
        do
        {
            try
            {
                using var scope = scopeFactory.CreateScope();
                await scope.ServiceProvider.GetRequiredService<DemoAccountCleaner>().DeleteExpiredAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                // A failed round is retried at the next tick; the job must keep running.
                logger.LogError(ex, "Demo account cleanup failed.");
            }
        } while (await WaitForNextTickAsync(timer, stoppingToken));
    }

    private static async Task<bool> WaitForNextTickAsync(PeriodicTimer timer, CancellationToken ct)
    {
        try
        {
            return await timer.WaitForNextTickAsync(ct);
        }
        catch (OperationCanceledException)
        {
            return false;
        }
    }
}
