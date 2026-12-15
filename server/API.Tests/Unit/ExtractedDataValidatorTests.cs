using API.DTOs.Ocr;
using API.Services.Extraction;
using API.Tests.Infrastructure;

namespace API.Tests.Unit;

public class ExtractedDataValidatorTests
{
    private static readonly DateOnly Today = new(2026, 12, 8);

    [Fact]
    public void A_consistent_invoice_has_no_warnings()
    {
        var warnings = ExtractedDataValidator.Validate(FakeInvoiceExtractor.CleanInvoice(Today), Today, TestRules.Allocation);

        Assert.Empty(warnings);
    }

    [Fact]
    public void Line_sum_that_does_not_match_the_subtotal_is_a_warning()
    {
        var data = FakeInvoiceExtractor.CleanInvoice(Today);
        data.Subtotal += 50m;
        data.Total += 50m; // keep subtotal + VAT = total, so only the line check fires

        var warnings = ExtractedDataValidator.Validate(data, Today, TestRules.Allocation);

        var warning = Assert.Single(warnings);
        Assert.Contains("סכום השורות", warning);
    }

    [Fact]
    public void Subtotal_plus_vat_that_does_not_match_the_total_is_a_warning()
    {
        var data = FakeInvoiceExtractor.CleanInvoice(Today);
        data.VatAmount += 10m;

        var warning = Assert.Single(ExtractedDataValidator.Validate(data, Today, TestRules.Allocation));
        Assert.Contains("מע״מ", warning);
    }

    [Fact]
    public void A_bad_tax_id_check_digit_is_a_warning()
    {
        var data = FakeInvoiceExtractor.CleanInvoice(Today);
        data.SupplierTaxId = "999999999";

        var warning = Assert.Single(ExtractedDataValidator.Validate(data, Today, TestRules.Allocation));
        Assert.Contains("ספרת ביקורת", warning);
    }

    [Fact]
    public void The_needs_attention_demo_invoice_gets_both_warnings()
    {
        var warnings = ExtractedDataValidator.Validate(FakeInvoiceExtractor.NeedsAttentionInvoice(Today), Today, TestRules.Allocation);

        Assert.Equal(2, warnings.Count);
        Assert.Contains(warnings, w => w.Contains("סכום השורות"));
        Assert.Contains(warnings, w => w.Contains("ספרת ביקורת"));
    }

    [Fact]
    public void Missing_items_and_future_dates_are_warnings()
    {
        var data = new ExtractedData { InvoiceDate = Today.AddDays(1) };

        var warnings = ExtractedDataValidator.Validate(data, Today, TestRules.Allocation);

        Assert.Contains(warnings, w => w.Contains("לא זוהו פריטים"));
        Assert.Contains(warnings, w => w.Contains("בעתיד"));
    }

    [Theory]
    [InlineData("123456782", true)]
    [InlineData("999999998", true)]
    [InlineData("12-345678-2", true)] // dashes are ignored
    [InlineData("000000018", true)]   // left padding
    [InlineData("18", true)]
    [InlineData("123456789", false)]
    [InlineData("999999999", false)]
    [InlineData("000000000", false)]
    [InlineData("1234567890", false)] // too long
    [InlineData("12345678a", false)]
    public void Israeli_tax_id_check_digit(string taxId, bool expected)
    {
        Assert.Equal(expected, ExtractedDataValidator.IsValidIsraeliTaxId(taxId));
    }
}
