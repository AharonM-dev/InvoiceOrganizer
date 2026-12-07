using System.Globalization;
using API.DTOs.Ocr;

namespace API.Services.Extraction;

/// <summary>
/// Post-extraction sanity checks. Pure and side-effect free: it never blocks saving,
/// it only returns warnings (Hebrew, user-facing) for the review screen.
/// </summary>
public static class ExtractedDataValidator
{
    /// <summary>Base tolerance for amount comparisons (a few agorot of rounding).</summary>
    public const decimal AmountTolerance = 0.05m;

    /// <summary>Invoices older than this are flagged as a likely misread year.</summary>
    public const int MaxAgeYears = 7;

    public static List<string> Validate(ExtractedData data, DateOnly today)
    {
        var warnings = new List<string>();

        CheckLines(data, warnings);
        CheckTotals(data, warnings);
        CheckTaxId(data.SupplierTaxId, warnings);
        CheckDate(data.InvoiceDate, today, warnings);

        return warnings;
    }

    private static void CheckLines(ExtractedData data, List<string> warnings)
    {
        if (data.Items.Count == 0)
        {
            warnings.Add("לא זוהו פריטים בחשבונית.");
            return;
        }

        for (var i = 0; i < data.Items.Count; i++)
        {
            var item = data.Items[i];
            if (item.LineTotal is { } printed && !AreClose(item.UnitPrice * item.Quantity, printed, AmountTolerance))
            {
                warnings.Add($"שורה {i + 1}: מחיר ליחידה × כמות ({Money(item.UnitPrice * item.Quantity)}) " +
                             $"אינו תואם לסכום השורה ({Money(printed)}).");
            }
        }

        // Rounding can accumulate per line, so the tolerance grows with the number of lines.
        var tolerance = Math.Max(AmountTolerance, 0.01m * data.Items.Count);
        var lineSum = data.Items.Sum(i => i.LineTotal ?? i.UnitPrice * i.Quantity);

        if (data.Subtotal is { } subtotal)
        {
            // Some invoices list VAT-inclusive line prices; a match with the grand total is fine too.
            var matchesTotal = data.Total is { } total && AreClose(lineSum, total, tolerance);
            if (!AreClose(lineSum, subtotal, tolerance) && !matchesTotal)
                warnings.Add($"סכום השורות ({Money(lineSum)}) אינו תואם לסכום לפני מע״מ ({Money(subtotal)}).");
        }
        else if (data.Total is { } total)
        {
            var matchesPreVat = data.VatAmount is { } vat && AreClose(lineSum, total - vat, tolerance);
            if (!AreClose(lineSum, total, tolerance) && !matchesPreVat)
                warnings.Add($"סכום השורות ({Money(lineSum)}) אינו תואם לסך החשבונית ({Money(total)}).");
        }
    }

    private static void CheckTotals(ExtractedData data, List<string> warnings)
    {
        if (data.Subtotal is { } subtotal && data.VatAmount is { } vat && data.Total is { } total &&
            !AreClose(subtotal + vat, total, AmountTolerance))
        {
            warnings.Add($"סכום לפני מע״מ ({Money(subtotal)}) + מע״מ ({Money(vat)}) " +
                         $"אינו שווה לסך החשבונית ({Money(total)}).");
        }
    }

    private static void CheckTaxId(string? taxId, List<string> warnings)
    {
        if (string.IsNullOrWhiteSpace(taxId))
            return;

        if (!IsValidIsraeliTaxId(taxId))
            warnings.Add($"מספר ח.פ / ע.מ של הספק ({taxId}) אינו תקין (ספרת ביקורת שגויה).");
    }

    private static void CheckDate(DateOnly? date, DateOnly today, List<string> warnings)
    {
        if (date is not { } d)
        {
            warnings.Add("לא זוהה תאריך חשבונית.");
            return;
        }

        if (d > today)
            warnings.Add($"תאריך החשבונית ({d:dd/MM/yyyy}) הוא בעתיד.");
        else if (d < today.AddYears(-MaxAgeYears))
            warnings.Add($"תאריך החשבונית ({d:dd/MM/yyyy}) ישן מ-{MaxAgeYears} שנים. ייתכן שהשנה זוהתה בטעות.");
    }

    /// <summary>
    /// Israeli ID / company (ח.פ) / licensed dealer (ע.מ) number check: up to 9 digits, left-padded
    /// with zeros; digits are weighted 1,2,1,2,…, two-digit products are reduced by summing their
    /// digits, and the total must be divisible by 10. Dashes and spaces are ignored.
    /// </summary>
    public static bool IsValidIsraeliTaxId(string value)
    {
        var digits = new string(value.Where(c => !char.IsWhiteSpace(c) && c != '-').ToArray());
        if (digits.Length is 0 or > 9 || !digits.All(char.IsAsciiDigit))
            return false;

        digits = digits.PadLeft(9, '0');
        if (digits.All(c => c == '0'))
            return false;

        var sum = 0;
        for (var i = 0; i < 9; i++)
        {
            var product = (digits[i] - '0') * (i % 2 == 0 ? 1 : 2);
            sum += product > 9 ? product - 9 : product;
        }

        return sum % 10 == 0;
    }

    private static bool AreClose(decimal a, decimal b, decimal tolerance) => Math.Abs(a - b) <= tolerance;

    private static string Money(decimal value) => value.ToString("N2", CultureInfo.InvariantCulture);
}
