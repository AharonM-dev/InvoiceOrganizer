using System.Net;
using System.Net.Http.Json;
using API.Data;
using API.DTOs;
using API.Services;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

public class DevSeederTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Seed_creates_a_usable_demo_user_once()
    {
        var options = new SeedUserOptions { Email = " Seed.User@Example.Test ", Password = "Seed-Password-1", Username = "Seed" };
        var today = new DateOnly(2026, 12, 8);

        var first = await factory.WithDbAsync(db => DevSeeder.SeedUserAsync(db, options, today));
        var second = await factory.WithDbAsync(db => DevSeeder.SeedUserAsync(db, options, today));

        Assert.True(first);
        Assert.False(second); // idempotent: the second run changes nothing

        var login = await factory.CreateClient().PostAsJsonAsync("/api/account/login",
            new LoginDto { Email = "seed.user@example.test", Password = options.Password });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);

        var counts = await factory.WithDbAsync(async db =>
        {
            var user = await db.Users.SingleAsync(u => u.Email == "seed.user@example.test");
            return new
            {
                Categories = await db.Categories.CountAsync(c => c.UserId == user.Id),
                Suppliers = await db.Suppliers.CountAsync(s => s.UserId == user.Id),
                Invoices = await db.Invoices.Where(i => i.UserId == user.Id).Select(i => i.InvoiceDate).ToListAsync(),
            };
        });
        Assert.Equal(DefaultCategories.Names.Count, counts.Categories);
        Assert.True(counts.Suppliers >= 1);
        Assert.NotEmpty(counts.Invoices);
        Assert.All(counts.Invoices, date => Assert.InRange(date, today.AddMonths(-4), today));
    }
}
