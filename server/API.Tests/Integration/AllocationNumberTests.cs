using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using API.Constants;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.Entities;
using API.Tests.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;

namespace API.Tests.Integration;

/// <summary>The allocation-number schedule from settings: the draft, the waiting list and the read-only route.</summary>
public class AllocationNumberTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    /// <summary>A draft over ₪5,000 before VAT, dated after 1.6.2026, with no allocation number.</summary>
    private static ExtractedData LargeDraft() => new()
    {
        SupplierName = "ספק גדול",
        InvoiceNumber = "BIG-1",
        InvoiceDate = new DateOnly(2026, 7, 1),
        DocumentType = DocumentType.TaxInvoice,
        Subtotal = 6_000m,
        VatAmount = 1_080m,
        Total = 7_080m,
        Items = [new() { Name = "שירות", UnitPrice = 6_000m, Quantity = 1, LineTotal = 6_000m }],
    };

    private Task<int> AddDocumentAsync(TestUser user, string status, ExtractedData? draft) =>
        factory.WithDbAsync(async db =>
        {
            var document = new UploadedDocument
            {
                UserId = user.Id,
                FilePath = $"uploads/{user.Id}/{Guid.NewGuid():N}.png",
                UploadedAt = DateTime.UtcNow,
                OcrStatus = status,
                ExtractedJson = draft is null ? null : JsonSerializer.Serialize(draft),
            };
            db.UploadedDocuments.Add(document);
            await db.SaveChangesAsync();
            return document.Id;
        });

    [Fact]
    public async Task The_draft_and_the_waiting_list_check_the_same_document_alike()
    {
        var user = await factory.RegisterUserAsync("allocation");
        // Stored before the schedule existed: no checks, as older drafts are.
        var documentId = await AddDocumentAsync(user, OcrStatuses.PendingValidation, LargeDraft());

        var waiting = Assert.Single((await user.Client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!);
        var draft = (await user.Client.GetFromJsonAsync<ExtractedData>($"/api/ocr/draft/{documentId}"))!;

        Assert.Equal(waiting.CheckCount, draft.Checks.Count);
        Assert.Equal(waiting.Checks.Select(c => (c.Code, c.Threshold)), draft.Checks.Select(c => (c.Code, c.Threshold)));
        var finding = Assert.Single(draft.Checks, c => c.Code == CheckCodes.AllocationMissing);
        Assert.Equal(5_000m, finding.Threshold);
        Assert.Single(draft.Warnings, w => w.Contains("מספר הקצאה"));
    }

    [Fact]
    public async Task A_draft_with_its_number_has_no_finding()
    {
        var user = await factory.RegisterUserAsync("allocation");
        var withNumber = LargeDraft();
        withNumber.AllocationNumber = "123456789";
        var documentId = await AddDocumentAsync(user, OcrStatuses.PendingValidation, withNumber);

        var draft = (await user.Client.GetFromJsonAsync<ExtractedData>($"/api/ocr/draft/{documentId}"))!;

        Assert.DoesNotContain(draft.Checks, c => c.Code == CheckCodes.AllocationMissing);
    }

    [Fact]
    public async Task The_schedule_is_read_only_by_a_signed_in_user()
    {
        var user = await factory.RegisterUserAsync("allocation");

        var response = await user.Client.GetAsync("/api/rules/allocation-thresholds");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("""[{"from":"2026-01-01","preVatAbove":10000},{"from":"2026-06-01","preVatAbove":5000}]""",
            await response.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await factory.CreateClient().GetAsync("/api/rules/allocation-thresholds")).StatusCode);
    }
}

/// <summary>The API with the schedule's rows written in the settings in reverse order.</summary>
public sealed class ReversedScheduleFactory : ApiFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["AllocationNumber:Thresholds:0:From"] = "2026-06-01",
            ["AllocationNumber:Thresholds:0:PreVatAbove"] = "5000",
            ["AllocationNumber:Thresholds:1:From"] = "2026-01-01",
            ["AllocationNumber:Thresholds:1:PreVatAbove"] = "10000",
        }));
    }
}

public class ReversedScheduleTests(ReversedScheduleFactory factory) : IClassFixture<ReversedScheduleFactory>
{
    [Fact]
    public async Task Rows_out_of_order_in_the_settings_still_pick_by_date()
    {
        var user = await factory.RegisterUserAsync("reversed");
        var schedule = await user.Client.GetStringAsync("/api/rules/allocation-thresholds");
        Assert.Equal("""[{"from":"2026-01-01","preVatAbove":10000},{"from":"2026-06-01","preVatAbove":5000}]""", schedule);

        var may = new ExtractedData { InvoiceDate = new DateOnly(2026, 5, 31), Subtotal = 6_000m };
        var june = new ExtractedData { InvoiceDate = new DateOnly(2026, 6, 1), Subtotal = 6_000m };
        var mayId = await AddDraftAsync(user, may);
        var juneId = await AddDraftAsync(user, june);

        var mayChecks = (await user.Client.GetFromJsonAsync<ExtractedData>($"/api/ocr/draft/{mayId}"))!.Checks;
        var juneChecks = (await user.Client.GetFromJsonAsync<ExtractedData>($"/api/ocr/draft/{juneId}"))!.Checks;

        Assert.DoesNotContain(mayChecks, c => c.Code == CheckCodes.AllocationMissing);
        Assert.Equal(5_000m, Assert.Single(juneChecks, c => c.Code == CheckCodes.AllocationMissing).Threshold);
    }

    private Task<int> AddDraftAsync(TestUser user, ExtractedData draft) =>
        factory.WithDbAsync(async db =>
        {
            var document = new UploadedDocument
            {
                UserId = user.Id,
                FilePath = $"uploads/{user.Id}/{Guid.NewGuid():N}.png",
                UploadedAt = DateTime.UtcNow,
                OcrStatus = OcrStatuses.PendingValidation,
                ExtractedJson = JsonSerializer.Serialize(draft),
            };
            db.UploadedDocuments.Add(document);
            await db.SaveChangesAsync();
            return document.Id;
        });
}
