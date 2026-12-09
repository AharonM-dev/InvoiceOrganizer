using System.Net;
using System.Net.Http.Json;
using API.DTOs;
using API.Entities;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Mvc;

namespace API.Tests.Integration;

/// <summary>Supplier tax ids (string, 9 digits with leading zeros), dealer type, default category and editing.</summary>
public class SupplierTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Tax_id_is_normalized_to_nine_digits_and_kept_unique_per_user()
    {
        var user = await factory.RegisterUserAsync();

        var created = await user.Client.PostAsJsonAsync("/api/suppliers",
            new SaveSupplierRequest { Name = "Leading Zero Ltd", TaxId = "1234-5678", DealerType = DealerType.Company });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var supplier = (await created.Content.ReadFromJsonAsync<SupplierDto>())!;
        Assert.Equal("012345678", supplier.TaxId);
        Assert.Equal(DealerType.Company, supplier.DealerType);

        // The same number written differently is still a duplicate; the 409 names the existing supplier.
        var duplicate = await user.Client.PostAsJsonAsync("/api/suppliers",
            new SaveSupplierRequest { Name = "Again", TaxId = "012345678" });
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        Assert.Contains("Leading Zero Ltd", await duplicate.Content.ReadAsStringAsync());

        var invalid = await user.Client.PostAsJsonAsync("/api/suppliers",
            new SaveSupplierRequest { Name = "Too long", TaxId = "1234567890" });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("TaxId", (await invalid.Content.ReadFromJsonAsync<ValidationProblemDetails>())!.Errors.Keys);

        // No tax id at all is allowed (and never a duplicate).
        Assert.Equal(HttpStatusCode.Created,
            (await user.Client.PostAsJsonAsync("/api/suppliers", new SaveSupplierRequest { Name = "No id 1" })).StatusCode);
        Assert.Equal(HttpStatusCode.Created,
            (await user.Client.PostAsJsonAsync("/api/suppliers", new SaveSupplierRequest { Name = "No id 2" })).StatusCode);
    }

    [Fact]
    public async Task Supplier_can_be_edited_and_its_default_category_must_be_the_users()
    {
        var user = await factory.RegisterUserAsync();
        var other = await factory.RegisterUserAsync("other");
        var categoryId = (await user.GetCategoriesAsync()).First().Id;
        var foreignCategoryId = (await other.GetCategoriesAsync()).First().Id;
        var supplierId = await user.CreateSupplierAsync("Before", "123456782");
        await user.CreateSupplierAsync("Taken", "999999998");

        var update = new SaveSupplierRequest
        {
            Name = "After", TaxId = "123456782", DealerType = DealerType.Exempt, DefaultCategoryId = categoryId,
        };
        var response = await user.Client.PutAsJsonAsync($"/api/suppliers/{supplierId}", update);
        response.EnsureSuccessStatusCode();
        var updated = (await response.Content.ReadFromJsonAsync<SupplierDto>())!;
        Assert.Equal(("After", DealerType.Exempt, (int?)categoryId), (updated.Name, updated.DealerType, updated.DefaultCategoryId));

        update.TaxId = "999999998"; // belongs to another supplier of the same user
        Assert.Equal(HttpStatusCode.Conflict,
            (await user.Client.PutAsJsonAsync($"/api/suppliers/{supplierId}", update)).StatusCode);

        update.TaxId = "123456782";
        update.DefaultCategoryId = foreignCategoryId;
        Assert.Equal(HttpStatusCode.BadRequest,
            (await user.Client.PutAsJsonAsync($"/api/suppliers/{supplierId}", update)).StatusCode);

        Assert.Equal(HttpStatusCode.NotFound,
            (await other.Client.PutAsJsonAsync($"/api/suppliers/{supplierId}", new SaveSupplierRequest { Name = "x" })).StatusCode);
    }

    [Fact]
    public async Task Draft_is_matched_to_a_supplier_by_tax_id()
    {
        var user = await factory.RegisterUserAsync();
        // The Fake "clean" scenario prints tax id 999999998; the name differs on purpose.
        var supplierId = await user.CreateSupplierAsync("Stored under another name", "999999998");

        for (var attempt = 0; attempt < 10; attempt++)
        {
            var draft = await user.WaitForDraftAsync(await user.UploadAsync());
            if (draft.SupplierTaxId != "999999998")
                continue; // the other Fake scenario; try another file

            Assert.Equal(supplierId, draft.SupplierId);
            return;
        }

        Assert.Fail("The Fake extractor never returned the clean scenario.");
    }
}
