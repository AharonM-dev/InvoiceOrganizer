using System.Net;
using System.Net.Http.Json;
using API.Controllers;
using API.DTOs;
using API.Services;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace API.Tests.Integration;

public class AccountTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Registration_creates_the_default_categories()
    {
        var user = await factory.RegisterUserAsync();

        var categories = await user.GetCategoriesAsync();

        Assert.Equal(DefaultCategories.Names.Order(), categories.Select(c => c.Name).Order());
        Assert.All(categories, c => Assert.False(c.IsGlobal));
    }

    [Fact]
    public async Task Deleting_an_account_removes_only_that_users_data()
    {
        var leaving = await factory.RegisterUserAsync("leaving");
        var staying = await factory.RegisterUserAsync("staying");

        await leaving.CreateInvoiceAsync(await leaving.CreateSupplierAsync());
        var stayingInvoiceId = await staying.CreateInvoiceAsync(await staying.CreateSupplierAsync());
        var stayingFile = await staying.Client.GetByteArrayAsync($"/api/documents/by-invoice/{stayingInvoiceId}/file");

        // The confirmation email is trimmed and case-insensitive.
        var delete = await leaving.Client.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/account")
        {
            Content = JsonContent.Create(new DeleteAccountRequest($"  {leaving.Email.ToUpperInvariant()} "))
        });
        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);

        // Nothing owned by the deleted user is left.
        var leftovers = await factory.WithDbAsync(async db => new[]
        {
            await db.Users.CountAsync(u => u.Id == leaving.Id),
            await db.Invoices.CountAsync(i => i.UserId == leaving.Id),
            await db.Suppliers.CountAsync(s => s.UserId == leaving.Id),
            await db.Categories.CountAsync(c => c.UserId == leaving.Id),
            await db.UploadedDocuments.CountAsync(d => d.UserId == leaving.Id),
        });
        Assert.All(leftovers, count => Assert.Equal(0, count));

        // The other user's data, including the uploaded file, is untouched.
        var invoice = await staying.Client.GetFromJsonAsync<InvoiceDetailDto>($"/api/invoices/{stayingInvoiceId}");
        Assert.NotEmpty(invoice!.Items);
        Assert.Single(await staying.Client.GetFromJsonAsync<List<SupplierDto>>("/api/suppliers") ?? []);
        Assert.Equal(DefaultCategories.Names.Count, (await staying.GetCategoriesAsync()).Count);
        Assert.Equal(stayingFile, await staying.Client.GetByteArrayAsync($"/api/documents/by-invoice/{stayingInvoiceId}/file"));

        // The deleted account can no longer log in.
        var login = await factory.CreateClient().PostAsJsonAsync("/api/account/login",
            new LoginDto { Email = leaving.Email, Password = leaving.Password });
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
    }

    [Fact]
    public async Task Delete_requires_the_matching_email()
    {
        var user = await factory.RegisterUserAsync();

        var delete = await user.Client.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/account")
        {
            Content = JsonContent.Create(new DeleteAccountRequest("someone-else@example.test"))
        });

        Assert.Equal(HttpStatusCode.BadRequest, delete.StatusCode);
        Assert.Equal(1, await factory.WithDbAsync(db => db.Users.CountAsync(u => u.Id == user.Id)));
    }
}
