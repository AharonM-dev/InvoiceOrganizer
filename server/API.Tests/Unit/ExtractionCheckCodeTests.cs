using API.DTOs.Ocr;
using API.Services.Extraction;
using API.Tests.Infrastructure;

namespace API.Tests.Unit;

/// <summary>Every check has a stable code with its values (Q-10), and keeps today's Hebrew text until R5.1.</summary>
public class ExtractionCheckCodeTests
{
    private static readonly DateOnly Today = new(2026, 12, 8);

    private static ExtractionCheck Only(ExtractedData data, string code, bool manual = false) =>
        Assert.Single(ExtractedDataValidator.Check(data, Today, TestRules.Allocation, manual), c => c.Code == code);

    [Fact]
    public void A_consistent_invoice_has_no_checks()
    {
        Assert.Empty(ExtractedDataValidator.Check(FakeInvoiceExtractor.CleanInvoice(Today), Today, TestRules.Allocation));
    }

    [Fact]
    public void No_lines()
    {
        var check = Only(new ExtractedData { InvoiceDate = Today }, CheckCodes.NoLines);

        Assert.Null(check.Line);
    }

    [Fact]
    public void A_line_whose_price_times_quantity_differs_from_its_amount()
    {
        var data = FakeInvoiceExtractor.CleanInvoice(Today);
        data.Items[1].LineTotal = 499m; // 2 × 250 = 500

        var check = Only(data, CheckCodes.LineMismatch);

        Assert.Equal((2, 500m, 499m), (check.Line, check.Computed, check.Printed));
    }

    [Fact]
    public void Lines_that_differ_from_the_subtotal()
    {
        var check = Only(FakeInvoiceExtractor.NeedsAttentionInvoice(Today), CheckCodes.LinesVsSubtotal);

        Assert.Equal((989.90m, 999.90m), (check.Computed, check.Printed));
    }

    [Fact]
    public void Lines_that_differ_from_the_total_when_there_is_no_subtotal()
    {
        var data = FakeInvoiceExtractor.CleanInvoice(Today);
        data.Subtotal = null;
        data.Total = 900m;

        var check = Only(data, CheckCodes.LinesVsTotal);

        Assert.Equal((710m, 900m), (check.Computed, check.Printed));
    }

    [Fact]
    public void Subtotal_plus_vat_that_differs_from_the_total()
    {
        var data = FakeInvoiceExtractor.CleanInvoice(Today);
        data.VatAmount = 137.80m;

        var check = Only(data, CheckCodes.TotalsMismatch);

        Assert.Equal((710m, 137.80m, 837.80m), (check.Subtotal, check.VatAmount, check.Total));
    }

    [Fact]
    public void A_tax_id_with_a_wrong_check_digit()
    {
        var check = Only(FakeInvoiceExtractor.NeedsAttentionInvoice(Today), CheckCodes.TaxIdCheckDigit);

        Assert.Equal("999999999", check.TaxId);
    }

    [Theory]
    [InlineData(null, "no-date")]
    [InlineData(1, "future-date")]
    [InlineData(-3000, "old-date")] // about 8 years
    public void Dates(int? daysFromToday, string code)
    {
        var data = FakeInvoiceExtractor.CleanInvoice(Today);
        data.InvoiceDate = daysFromToday is { } days ? Today.AddDays(days) : null;

        var check = Only(data, code);

        Assert.Equal(data.InvoiceDate, check.Date);
        Assert.Equal(code == CheckCodes.OldDate ? ExtractedDataValidator.MaxAgeYears : null, check.Years);
    }

    [Fact]
    public void Validate_stores_the_codes_on_the_draft_and_returns_todays_hebrew_text()
    {
        var future = Today.AddDays(1);
        var data = FakeInvoiceExtractor.NeedsAttentionInvoice(Today);
        data.Items[0].LineTotal = 899m;
        data.VatAmount = 170m;
        data.InvoiceDate = future;

        var warnings = ExtractedDataValidator.Validate(data, Today, TestRules.Allocation);

        Assert.Equal(
            [CheckCodes.LineMismatch, CheckCodes.LinesVsSubtotal, CheckCodes.TotalsMismatch, CheckCodes.TaxIdCheckDigit, CheckCodes.FutureDate],
            data.Checks.Select(c => c.Code));
        Assert.Equal(
            [
                "שורה 1: מחיר ליחידה × כמות (900.00) אינו תואם לסכום השורה (899.00).",
                "סכום השורות (988.90) אינו תואם לסכום לפני מע״מ (999.90).",
                "סכום לפני מע״מ (999.90) + מע״מ (170.00) אינו שווה לסך החשבונית (1,179.88).",
                "מספר ח.פ / ע.מ של הספק (999999999) אינו תקין (ספרת ביקורת שגויה).",
                $"תאריך החשבונית ({future:dd/MM/yyyy}) הוא בעתיד.",
            ],
            warnings);
    }

    [Fact]
    public void The_other_messages_keep_their_hebrew_text()
    {
        var old = Today.AddYears(-8);
        var noSubtotal = FakeInvoiceExtractor.CleanInvoice(Today);
        noSubtotal.Subtotal = null;
        noSubtotal.Total = 900m;

        Assert.Equal(["לא זוהו פריטים בחשבונית.", "לא זוהה תאריך חשבונית."],
            ExtractedDataValidator.Validate(new ExtractedData(), Today, TestRules.Allocation));
        Assert.Equal(["סכום השורות (710.00) אינו תואם לסך החשבונית (900.00)."],
            ExtractedDataValidator.Validate(noSubtotal, Today, TestRules.Allocation));
        Assert.Equal([$"תאריך החשבונית ({old:dd/MM/yyyy}) ישן מ-7 שנים. ייתכן שהשנה זוהתה בטעות."],
            ExtractedDataValidator.Validate(new ExtractedData { InvoiceDate = old, Items = [new() { UnitPrice = 1m }] }, Today, TestRules.Allocation));
    }

    [Fact]
    public void The_codes_are_stable()
    {
        Assert.Equal(
            ["no-lines", "line-mismatch", "lines-vs-subtotal", "lines-vs-total", "totals-mismatch",
             "tax-id-check-digit", "no-date", "future-date", "old-date", "allocation-missing", "vat-missing",
             "duplicate-invoice"],
            CheckCodes.All);
    }

    [Fact]
    public void A_manual_entry_with_only_a_total_says_its_vat_counts_as_zero()
    {
        var totalOnly = new ExtractedData { InvoiceDate = Today, Total = 234m, Items = [new() { UnitPrice = 234m, Quantity = 1 }] };

        Only(totalOnly, CheckCodes.VatMissing, manual: true);
        // A draft as read never gets it (D-30 B1 is about manual entry), and a VAT of 0 typed on purpose is entered.
        Assert.DoesNotContain(ExtractedDataValidator.Check(totalOnly, Today, TestRules.Allocation), c => c.Code == CheckCodes.VatMissing);
        totalOnly.VatAmount = 0m;
        Assert.DoesNotContain(ExtractedDataValidator.Check(totalOnly, Today, TestRules.Allocation, manual: true),
            c => c.Code == CheckCodes.VatMissing);
    }

    [Fact]
    public void A_supplier_from_the_list_has_its_tax_id_on_file_so_it_is_not_checked()
    {
        var data = FakeInvoiceExtractor.NeedsAttentionInvoice(Today);
        Only(data, CheckCodes.TaxIdCheckDigit);

        data.SupplierId = 7;
        Assert.DoesNotContain(ExtractedDataValidator.Check(data, Today, TestRules.Allocation), c => c.Code == CheckCodes.TaxIdCheckDigit);
    }
}
