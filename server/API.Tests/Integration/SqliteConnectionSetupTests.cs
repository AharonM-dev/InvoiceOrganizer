using API.Data;
using API.Tests.Infrastructure;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

/// <summary>
/// Each connection gets a Unicode <c>lower()</c> and a busy wait (T-14, T-8 ee), and a file database is put in WAL
/// mode at startup (T-8 ee).
/// </summary>
public class SqliteConnectionSetupTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static async Task<object?> ScalarAsync(AppDbContext db, string sql)
    {
        await db.Database.OpenConnectionAsync();
        try
        {
            await using var command = db.Database.GetDbConnection().CreateCommand();
            command.CommandText = sql;
            return await command.ExecuteScalarAsync();
        }
        finally
        {
            await db.Database.CloseConnectionAsync();
        }
    }

    [Fact]
    public async Task The_apis_connections_have_the_unicode_lower_and_the_busy_wait()
    {
        // The test factory builds its own options, so this also proves the setup doesn't depend on Program.cs.
        await factory.WithDbAsync(async db =>
        {
            Assert.Equal("café noir été", await ScalarAsync(db, "SELECT lower('CAFÉ Noir ÉTÉ');"));
            Assert.Equal("ספק 123 abc", await ScalarAsync(db, "SELECT lower('ספק 123 ABC');"));
            Assert.Equal(DBNull.Value, await ScalarAsync(db, "SELECT lower(NULL);"));
            Assert.Equal((long)SqliteConnectionSetup.BusyTimeoutMilliseconds, await ScalarAsync(db, "PRAGMA busy_timeout;"));
        });
    }

    [Fact]
    public async Task A_file_database_is_put_in_wal_mode_and_keeps_it()
    {
        var path = Path.Combine(Path.GetTempPath(), $"invoice-wal-{Guid.NewGuid():N}.db");
        try
        {
            await using (var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
                             .UseSqlite($"Data Source={path}").Options))
            {
                Assert.Equal("wal", await SqliteConnectionSetup.UseWriteAheadLogAsync(db));
                Assert.Equal((long)SqliteConnectionSetup.BusyTimeoutMilliseconds, await ScalarAsync(db, "PRAGMA busy_timeout;"));
            }

            // The mode is stored in the file: a plain connection, with none of the setup, reads it back.
            await using var plain = new SqliteConnection($"Data Source={path};Pooling=False");
            await plain.OpenAsync();
            await using var command = plain.CreateCommand();
            command.CommandText = "PRAGMA journal_mode;";
            Assert.Equal("wal", await command.ExecuteScalarAsync());
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var file in new[] { path, path + "-wal", path + "-shm" })
                File.Delete(file);
        }
    }

    [Fact]
    public async Task An_in_memory_database_is_left_as_it_is()
    {
        await factory.WithDbAsync(async db =>
        {
            Assert.Null(await SqliteConnectionSetup.UseWriteAheadLogAsync(db));
            Assert.Equal("memory", await ScalarAsync(db, "PRAGMA journal_mode;"));
        });
    }
}
