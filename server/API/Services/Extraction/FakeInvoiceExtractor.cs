using System.Security.Cryptography;
using API.DTOs.Ocr;
using Microsoft.Extensions.Options;

namespace API.Services.Extraction;

/// <summary>
/// Default provider. Returns fixed, clearly fictitious demo data so the whole
/// upload → extraction → review → save flow runs without any API key.
/// The document content is never read, only hashed to pick one of three scenarios (<see cref="ScenarioFor"/>):
/// two clean invoices from different suppliers, or one with deliberate inconsistencies that trigger
/// validation warnings. The same file always gets the same scenario, so a retry gives the same draft.
/// </summary>
public class FakeInvoiceExtractor : IInvoiceExtractor
{
    private readonly ExtractionOptions _options;
    private readonly TimeProvider _time;

    public FakeInvoiceExtractor(IOptions<ExtractionOptions> options, TimeProvider time)
    {
        _options = options.Value;
        _time = time;
    }

    public async Task<ExtractedData> ExtractAsync(byte[] file, string mimeType, CancellationToken ct)
    {
        if (_options.FakeDelayMilliseconds > 0)
            await Task.Delay(_options.FakeDelayMilliseconds, ct);

        var today = DateOnly.FromDateTime(_time.GetLocalNow().DateTime);
        return DraftFor(ScenarioFor(file), today);
    }

    /// <summary>The scenario a file gets: picked by the first byte of its SHA-256; an empty file is clean.</summary>
    public static FakeScenario ScenarioFor(byte[] file) =>
        file.Length == 0 ? FakeScenario.Clean : (FakeScenario)(SHA256.HashData(file)[0] % 3);

    public static ExtractedData DraftFor(FakeScenario scenario, DateOnly today) => scenario switch
    {
        FakeScenario.NeedsAttention => NeedsAttentionInvoice(today),
        FakeScenario.SecondClean => SecondCleanInvoice(today),
        _ => CleanInvoice(today),
    };

    /// <summary>Consistent totals and a valid (fictitious) tax id: no warnings expected.</summary>
    public static ExtractedData CleanInvoice(DateOnly today) => new()
    {
        SupplierName = "ספק לדוגמה בע״מ",
        SupplierTaxId = "999999998", // passes the check digit, not a real company
        InvoiceNumber = "DEMO-1001",
        InvoiceDate = today.AddDays(-3),
        Currency = "ILS",
        Items =
        [
            new() { Name = "מנוי חודשי לתוכנה (הדגמה)", UnitPrice = 120.00m, Quantity = 1, LineTotal = 120.00m },
            new() { Name = "שעת ייעוץ טכני (הדגמה)", UnitPrice = 250.00m, Quantity = 2, LineTotal = 500.00m },
            new() { Name = "נייר מדפסת A4, חבילה (הדגמה)", UnitPrice = 22.50m, Quantity = 4, LineTotal = 90.00m },
        ],
        Subtotal = 710.00m,
        VatAmount = 127.80m,
        Total = 837.80m,
    };

    /// <summary>Invalid tax id check digit and a line sum that does not match the subtotal.</summary>
    public static ExtractedData NeedsAttentionInvoice(DateOnly today) => new()
    {
        SupplierName = "חברת הדגמה לציוד משרדי בע״מ",
        SupplierTaxId = "999999999", // wrong check digit on purpose
        InvoiceNumber = "DEMO-2002",
        InvoiceDate = today.AddDays(-10),
        Currency = "ILS",
        Items =
        [
            new() { Name = "כיסא משרדי (הדגמה)", UnitPrice = 450.00m, Quantity = 2, LineTotal = 900.00m },
            new() { Name = "מנורת שולחן (הדגמה)", UnitPrice = 89.90m, Quantity = 1, LineTotal = 89.90m },
        ],
        Subtotal = 999.90m, // lines add up to 989.90
        VatAmount = 179.98m,
        Total = 1179.88m,
    };

    /// <summary>A second clean invoice, from another fictitious supplier: no warnings expected.</summary>
    public static ExtractedData SecondCleanInvoice(DateOnly today) => new()
    {
        SupplierName = "משרדיה לדוגמה בע״מ",
        SupplierTaxId = "517654323", // passes the check digit, not a real company
        InvoiceNumber = "DEMO-3003",
        InvoiceDate = today.AddDays(-6),
        Currency = "ILS",
        Items =
        [
            new() { Name = "טונר למדפסת (הדגמה)", UnitPrice = 289.00m, Quantity = 1, LineTotal = 289.00m },
            new() { Name = "קלסרים, חבילה (הדגמה)", UnitPrice = 34.90m, Quantity = 3, LineTotal = 104.70m },
        ],
        Subtotal = 393.70m,
        VatAmount = 70.87m,
        Total = 464.57m,
    };
}

/// <summary>The Fake provider's drafts; the value is the file hash's first byte modulo 3.</summary>
public enum FakeScenario
{
    Clean = 0,
    NeedsAttention = 1,
    SecondClean = 2,
}
