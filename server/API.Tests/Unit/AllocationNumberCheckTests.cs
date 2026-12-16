using API.DTOs.Ocr;
using API.Entities;
using API.Services.Extraction;
using API.Services.Invoices;
using API.Tests.Infrastructure;

namespace API.Tests.Unit;

/// <summary>The allocation-number check by the dated schedule (spec §5.2a): code <c>allocation-missing</c>.</summary>
public class AllocationNumberCheckTests
{
    private static readonly DateOnly Today = new(2026, 12, 15);

    private static ExtractedData Draft(DateOnly date, decimal? subtotal, decimal? vat = null, decimal? total = null,
        string? allocationNumber = null, DocumentType? type = DocumentType.TaxInvoice, string? currency = "ILS") => new()
    {
        InvoiceDate = date,
        Currency = currency,
        Subtotal = subtotal,
        VatAmount = vat,
        Total = total,
        AllocationNumber = allocationNumber,
        DocumentType = type,
    };

    private static ExtractionCheck? Finding(ExtractedData data, AllocationNumberOptions? schedule = null) =>
        ExtractedDataValidator.Check(data, Today, schedule ?? TestRules.Allocation)
            .SingleOrDefault(c => c.Code == CheckCodes.AllocationMissing);

    [Fact]
    public void Above_the_threshold_of_the_date_with_no_number_is_a_finding_with_the_threshold()
    {
        var march = new DateOnly(2026, 3, 1);

        Assert.Null(Finding(Draft(march, 10_000.00m)));
        var finding = Finding(Draft(march, 10_000.01m));
        Assert.NotNull(finding);
        Assert.Equal(10_000m, finding.Threshold);
    }

    [Fact]
    public void The_lower_threshold_starts_on_its_first_day()
    {
        Assert.Equal(5_000m, Finding(Draft(new DateOnly(2026, 6, 1), 5_000.01m))?.Threshold);
        Assert.Null(Finding(Draft(new DateOnly(2026, 5, 31), 5_000.01m)));
    }

    [Fact]
    public void Before_the_first_row_there_is_no_check()
    {
        Assert.Null(Finding(Draft(new DateOnly(2025, 12, 31), 1_000_000m)));
    }

    [Theory]
    [InlineData("123456789", false)]
    [InlineData(null, true)]
    [InlineData("", true)]
    [InlineData("   ", true)]
    public void Only_a_real_number_answers_the_check(string? number, bool expected)
    {
        Assert.Equal(expected, Finding(Draft(new DateOnly(2026, 7, 1), 6_000m, allocationNumber: number)) is not null);
    }

    [Fact]
    public void With_no_subtotal_the_pre_vat_amount_is_total_minus_vat()
    {
        var july = new DateOnly(2026, 7, 1);

        Assert.NotNull(Finding(Draft(july, subtotal: null, vat: 1_000m, total: 6_000.01m)));
        Assert.Null(Finding(Draft(july, subtotal: null, vat: 1_000m, total: 6_000m)));
    }

    [Fact]
    public void With_no_pre_vat_amount_there_is_no_check()
    {
        var july = new DateOnly(2026, 7, 1);

        Assert.Null(Finding(Draft(july, subtotal: null)));
        // A total alone doesn't say what was before VAT.
        Assert.Null(Finding(Draft(july, subtotal: null, total: 1_000_000m)));
        // No date: no row of the schedule applies.
        Assert.Null(Finding(new ExtractedData { Subtotal = 1_000_000m }));
    }

    [Fact]
    public void A_receipt_needs_no_number_and_a_missing_type_is_checked_like_an_invoice()
    {
        var july = new DateOnly(2026, 7, 1);

        Assert.Null(Finding(Draft(july, 6_000m, type: DocumentType.Receipt)));
        Assert.NotNull(Finding(Draft(july, 6_000m, type: DocumentType.TaxInvoiceReceipt)));
        Assert.NotNull(Finding(Draft(july, 6_000m, type: null)));
    }

    [Theory]
    [InlineData("ILS")]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("ils")]
    [InlineData(" ILS ")]
    [InlineData("₪")]
    [InlineData("NIS")]
    [InlineData("nis")]
    [InlineData("ש״ח")]
    public void A_draft_in_shekels_or_with_no_currency_is_checked(string? currency)
    {
        var finding = Finding(Draft(new DateOnly(2026, 7, 1), 6_000m, currency: currency));

        Assert.NotNull(finding);
        Assert.Equal(5_000m, finding.Threshold);
    }

    [Theory]
    [InlineData("USD", 6_000)]
    [InlineData("$", 6_000)]
    [InlineData("EUR", 1_000_000)] // far above the threshold in shekels at any rate: still not checked (T-8 x)
    [InlineData("eur", 2_000)]
    public void A_draft_in_another_currency_is_never_checked(string currency, decimal preVat)
    {
        Assert.Null(Finding(Draft(new DateOnly(2026, 7, 1), preVat, currency: currency)));
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("  ", null)]
    [InlineData("₪", "ILS")]
    [InlineData("Nis", "ILS")]
    [InlineData("ש\"ח", "ILS")]
    [InlineData("שח", "ILS")]
    [InlineData("$", "USD")]
    [InlineData("€", "EUR")]
    [InlineData(" gbp ", "GBP")]
    public void Currencies_are_read_as_codes(string? currency, string? expected)
    {
        Assert.Equal(expected, ExtractedDataValidator.NormalizeCurrency(currency));
    }

    [Fact]
    public void A_schedule_out_of_order_still_picks_by_date()
    {
        var reversed = new AllocationNumberOptions
        {
            Thresholds =
            [
                new() { From = new DateOnly(2026, 6, 1), PreVatAbove = 5_000m },
                new() { From = new DateOnly(2026, 1, 1), PreVatAbove = 10_000m },
            ],
        };

        Assert.Equal(10_000m, reversed.ThresholdOn(new DateOnly(2026, 5, 31)));
        Assert.Equal(5_000m, reversed.ThresholdOn(new DateOnly(2026, 6, 1)));
        Assert.Null(reversed.ThresholdOn(new DateOnly(2025, 12, 31)));
        Assert.Equal([new DateOnly(2026, 1, 1), new DateOnly(2026, 6, 1)], reversed.Schedule().Select(t => t.From));
        Assert.Null(Finding(Draft(new DateOnly(2026, 5, 31), 6_000m), reversed));
        Assert.Equal(5_000m, Finding(Draft(new DateOnly(2026, 6, 1), 6_000m), reversed)?.Threshold);
    }

    [Fact]
    public void The_finding_has_hebrew_text_until_the_client_words_it()
    {
        var data = Draft(new DateOnly(2026, 7, 1), 6_000m, vat: 1_080m, total: 7_080m);
        data.Items = [new() { Name = "שירות", UnitPrice = 6_000m, Quantity = 1, LineTotal = 6_000m }];

        var warnings = ExtractedDataValidator.Validate(data, Today, TestRules.Allocation);

        Assert.Equal(["הסכום לפני מע״מ גבוה מ-5,000.00 ואין מספר הקצאה. בלי מספר הקצאה לא ניתן לקזז את המע״מ."], warnings);
        Assert.Equal([CheckCodes.AllocationMissing], data.Checks.Select(c => c.Code));
    }

    [Fact]
    public void A_recheck_replaces_the_stored_check_text_and_keeps_the_extractors_own_warnings()
    {
        // Stored as the worker did before the schedule existed: an extractor warning, then the validator's text.
        var data = Draft(new DateOnly(2026, 7, 1), 6_000m, vat: 1_080m, total: 7_080m);
        data.Warnings.Add("הערה מהקורא.");
        data.Warnings.AddRange(ExtractedDataValidator.Validate(data, Today, new AllocationNumberOptions()));
        Assert.Equal([CheckCodes.NoLines], data.Checks.Select(c => c.Code));

        ExtractedDataValidator.Recheck(data, Today, TestRules.Allocation);

        Assert.Equal([CheckCodes.NoLines, CheckCodes.AllocationMissing], data.Checks.Select(c => c.Code));
        Assert.Equal(
            [
                "הערה מהקורא.",
                "לא זוהו פריטים בחשבונית.",
                "הסכום לפני מע״מ גבוה מ-5,000.00 ואין מספר הקצאה. בלי מספר הקצאה לא ניתן לקזז את המע״מ.",
            ],
            data.Warnings);

        // A draft stored before codes existed has the text but no checks: no doubles.
        data.Checks = [];
        ExtractedDataValidator.Recheck(data, Today, TestRules.Allocation);
        Assert.Equal(3, data.Warnings.Count);
    }
}
