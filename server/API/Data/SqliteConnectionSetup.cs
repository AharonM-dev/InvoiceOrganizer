using System.Data.Common;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace API.Data;

/// <summary>
/// Sets up each SQLite connection the context opens: a Unicode <c>lower()</c> and a busy wait. Added in
/// <see cref="AppDbContext"/>'s <c>OnConfiguring</c>, so the API, the test factory and the design-time tools all
/// get it, whatever options they build, for every connection EF opens itself.
/// </summary>
public sealed class SqliteConnectionSetup : DbConnectionInterceptor
{
    public static readonly SqliteConnectionSetup Instance = new();

    /// <summary>
    /// How long SQLite itself waits for another connection's lock before it answers "database is locked".
    /// Microsoft.Data.Sqlite retries a busy statement for its command timeout (30 s by default) on top of this;
    /// SQLite's own wait also covers the steps that retry doesn't.
    /// </summary>
    public const int BusyTimeoutMilliseconds = 5_000;

    private SqliteConnectionSetup() { }

    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData) =>
        Configure(connection);

    public override Task ConnectionOpenedAsync(DbConnection connection, ConnectionEndEventData eventData,
        CancellationToken cancellationToken = default)
    {
        Configure(connection);
        return Task.CompletedTask;
    }

    private static void Configure(DbConnection connection)
    {
        if (connection is not SqliteConnection sqlite)
            return;

        // SQLite's lower() folds A–Z only, so "CAFÉ" and "Café" never meet. This one folds every letter, as the
        // search term is folded in C# (T-14). Deterministic, so SQLite may use it wherever the built-in was allowed.
        sqlite.CreateFunction("lower", (string? text) => text?.ToLowerInvariant(), isDeterministic: true);

        using var command = sqlite.CreateCommand();
        command.CommandText = $"PRAGMA busy_timeout = {BusyTimeoutMilliseconds};";
        command.ExecuteNonQuery();
    }

    /// <summary>
    /// Puts a file database in write-ahead-log mode, so readers and a writer no longer block each other (T-8 ee).
    /// The mode is stored in the file, so once at startup is enough. An in-memory database is left as it is.
    /// </summary>
    /// <returns>The journal mode after the call, or null for an in-memory database.</returns>
    public static async Task<string?> UseWriteAheadLogAsync(AppDbContext db)
    {
        if (db.Database.GetDbConnection() is not SqliteConnection connection || IsInMemory(connection.ConnectionString))
            return null;

        await db.Database.OpenConnectionAsync();
        try
        {
            await using var command = connection.CreateCommand();
            command.CommandText = "PRAGMA journal_mode = WAL;";
            return (string?)await command.ExecuteScalarAsync();
        }
        finally
        {
            await db.Database.CloseConnectionAsync();
        }
    }

    /// <inheritdoc cref="UseWriteAheadLogAsync(AppDbContext)"/>
    public static async Task UseWriteAheadLogAsync(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        await UseWriteAheadLogAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private static bool IsInMemory(string connectionString)
    {
        var builder = new SqliteConnectionStringBuilder(connectionString);
        return builder.Mode == SqliteOpenMode.Memory
               || string.IsNullOrEmpty(builder.DataSource)
               || builder.DataSource == ":memory:";
    }
}
