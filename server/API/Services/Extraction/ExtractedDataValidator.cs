using System.Globalization;
using API.DTOs.Ocr;
using API.Entities;
using API.Services.Invoices;

namespace API.Services.Extraction;

/// <summary>
/// Post-extraction sanity checks. Never blocks saving: it only reports findings for the review screen,
/// as <see cref="ExtractionCheck"/> codes (Q-10) and, until R5.1 moves the wording to the client, as Hebrew text.
/// </summary>
public static class ExtractedDataValidator
{
    /// <summary>Base tolerance for amount comparisons (a few agorot of rounding).</summary>
    public const decimal AmountTolerance = 0.05m;

    /// <summary>Invoices older than this are flagged as a likely misread year.</summary>
    public const int MaxAgeYears = 7;

    /// <summary>
    /// Checks the draft, stores the findings in <see cref="ExtractedData.Checks"/> and returns them as Hebrew
    /// warnings for today's review screen.
    /// </summary>
    public static List<string> Validate(ExtractedData data, DateOnly today, AllocationNumberOptions allocation)
    {
        data.Checks = Check(data, today, allocation);
        return data.Checks.Select(Message).ToList();
    }

    /// <summary>
    /// Checks a stored draft again, against today and the current schedule, as the waiting list does: replaces
    /// <see cref="ExtractedData.Checks"/>, and in <see cref="ExtractedData.Warnings"/> replaces the text of the
    /// stored checks with the text of the new ones. The extractor's own warnings stay.
    /// </summary>
    public static void Recheck(ExtractedData data, DateOnly today, AllocationNumberOptions allocation)
    {
        var stale = data.Checks.Select(MessageOrNull).OfType<string>().ToHashSet();
        var checks = Check(data, today, allocation);
        var messages = checks.Select(Message).ToList();

        // Drafts stored before codes existed have no stored checks: dropping the new texts too avoids doubles.
        data.Warnings = data.Warnings.Where(w => !stale.Contains(w) && !messages.Contains(w)).Concat(messages).ToList();
        data.Checks = checks;
    }

    /// <summary>
    /// The findings for a draft, as codes. Pure. <paramref name="manual"/>: typed by hand rather than read, which only
    /// the client's mirror sees today (invoice-checks.ts): the server checks drafts as read.
    /// </summary>
    public static List<ExtractionCheck> Check(ExtractedData data, DateOnly today, AllocationNumberOptions allocation,
        bool manual = false)
    {
        var checks = new List<ExtractionCheck>();

        CheckLines(data, checks);
        CheckTotals(data, checks);
        if (manual)
            CheckVatEntered(data, checks);
        // A supplier from the user's list has its ח.פ. on file already: only a new supplier's is saved, so checked.
        if (data.SupplierId is null)
            CheckTaxId(data.SupplierTaxId, checks);
        CheckDate(data.InvoiceDate, today, checks);
        CheckAllocationNumber(data, allocation, checks);

        return checks;
    }

    private static void CheckLines(ExtractedData data, List<ExtractionCheck> checks)
    {
        if (data.Items.Count == 0)
        {
            checks.Add(new ExtractionCheck { Code = CheckCodes.NoLines });
            return;
        }

        for (var i = 0; i < data.Items.Count; i++)
        {
            var item = data.Items[i];
            if (item.LineTotal is { } printed && !AreClose(item.UnitPrice * item.Quantity, printed, AmountTolerance))
            {
                checks.Add(new ExtractionCheck
                {
                    Code = CheckCodes.LineMismatch, Line = i + 1, Computed = item.UnitPrice * item.Quantity, Printed = printed,
                });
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
                checks.Add(new ExtractionCheck { Code = CheckCodes.LinesVsSubtotal, Computed = lineSum, Printed = subtotal });
        }
        else if (data.Total is { } total)
        {
            var matchesPreVat = data.VatAmount is { } vat && AreClose(lineSum, total - vat, tolerance);
            if (!AreClose(lineSum, total, tolerance) && !matchesPreVat)
                checks.Add(new ExtractionCheck { Code = CheckCodes.LinesVsTotal, Computed = lineSum, Printed = total });
        }
    }

    private static void CheckTotals(ExtractedData data, List<ExtractionCheck> checks)
    {
        if (data.Subtotal is { } subtotal && data.VatAmount is { } vat && data.Total is { } total &&
            !AreClose(subtotal + vat, total, AmountTolerance))
        {
            checks.Add(new ExtractionCheck { Code = CheckCodes.TotalsMismatch, Subtotal = subtotal, VatAmount = vat, Total = total });
        }
    }

    /// <summary>
    /// A manual entry with amounts but no VAT is summed with VAT 0, so it says so (D-30, B1). Nothing is derived. A
    /// VAT of 0 typed on purpose is entered.
    /// </summary>
    private static void CheckVatEntered(ExtractedData data, List<ExtractionCheck> checks)
    {
        if (data.VatAmount is null && (data.Total is not null || data.Subtotal is not null))
            checks.Add(new ExtractionCheck { Code = CheckCodes.VatMissing });
    }

    private static void CheckTaxId(string? taxId, List<ExtractionCheck> checks)
    {
        if (string.IsNullOrWhiteSpace(taxId))
            return;

        if (!IsValidIsraeliTaxId(taxId))
            checks.Add(new ExtractionCheck { Code = CheckCodes.TaxIdCheckDigit, TaxId = taxId });
    }

    private static void CheckDate(DateOnly? date, DateOnly today, List<ExtractionCheck> checks)
    {
        if (date is not { } d)
        {
            checks.Add(new ExtractionCheck { Code = CheckCodes.NoDate });
            return;
        }

        if (d > today)
            checks.Add(new ExtractionCheck { Code = CheckCodes.FutureDate, Date = d });
        else if (d < today.AddYears(-MaxAgeYears))
            checks.Add(new ExtractionCheck { Code = CheckCodes.OldDate, Date = d, Years = MaxAgeYears });
    }

    /// <summary>
    /// Spec §5.2a: above the threshold in force on the invoice date, before VAT, an invoice needs an allocation
    /// number. A receipt isn't a tax invoice, so it never needs one. A missing document type is checked like an
    /// invoice: most drafts have none yet, and the warning never blocks a save.
    /// </summary>
    /// <remarks>
    /// The thresholds are in shekels and only an Israeli invoice in shekels carries an allocation number, so a
    /// draft in another currency is never checked (there is no exchange rate to convert it). A blank currency is
    /// read as shekels, as the invoice is saved.
    /// </remarks>
    private static void CheckAllocationNumber(ExtractedData data, AllocationNumberOptions allocation, List<ExtractionCheck> checks)
    {
        if (data.DocumentType == DocumentType.Receipt || !string.IsNullOrWhiteSpace(data.AllocationNumber))
            return;

        if (NormalizeCurrency(data.Currency) is { } currency && currency != Shekel)
            return;

        if (data.InvoiceDate is not { } date || allocation.ThresholdOn(date) is not { } threshold)
            return;

        var preVat = data.Subtotal ?? (data.Total is { } total && data.VatAmount is { } vat ? total - vat : null);
        if (preVat > threshold)
            checks.Add(new ExtractionCheck { Code = CheckCodes.AllocationMissing, Threshold = threshold });
    }

    private const string Shekel = "ILS";

    /// <summary>
    /// The currency as an upper-case code, or null when it is blank. The shekel's sign and names ("₪", "NIS", "ש״ח")
    /// are ILS and "$" and "€" are USD and EUR, in any case; any other value is kept, trimmed and upper-cased.
    /// Shared by the Gemini parser and the allocation check.
    /// </summary>
    public static string? NormalizeCurrency(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        var code = value.Trim().ToUpperInvariant();
        return code switch
        {
            "₪" or "NIS" or "ש\"ח" or "ש״ח" or "שח" => Shekel,
            "$" => "USD",
            "€" => "EUR",
            _ => code
        };
    }

    /// <summary>
    /// Today's Hebrew text for a finding. Kept word for word: the current review screen groups warnings by it.
    /// R5.1 moves the wording to the client.
    /// </summary>
    private static string Message(ExtractionCheck c) => c.Code switch
    {
        CheckCodes.NoLines => "לא זוהו פריטים בחשבונית.",
        CheckCodes.LineMismatch =>
            $"שורה {c.Line}: מחיר ליחידה × כמות ({Money(c.Computed)}) אינו תואם לסכום השורה ({Money(c.Printed)}).",
        CheckCodes.LinesVsSubtotal => $"סכום השורות ({Money(c.Computed)}) אינו תואם לסכום לפני מע״מ ({Money(c.Printed)}).",
        CheckCodes.LinesVsTotal => $"סכום השורות ({Money(c.Computed)}) אינו תואם לסך החשבונית ({Money(c.Printed)}).",
        CheckCodes.TotalsMismatch =>
            $"סכום לפני מע״מ ({Money(c.Subtotal)}) + מע״מ ({Money(c.VatAmount)}) אינו שווה לסך החשבונית ({Money(c.Total)}).",
        CheckCodes.TaxIdCheckDigit => $"מספר ח.פ / ע.מ של הספק ({c.TaxId}) אינו תקין (ספרת ביקורת שגויה).",
        CheckCodes.NoDate => "לא זוהה תאריך חשבונית.",
        CheckCodes.FutureDate => $"תאריך החשבונית ({c.Date:dd/MM/yyyy}) הוא בעתיד.",
        CheckCodes.OldDate => $"תאריך החשבונית ({c.Date:dd/MM/yyyy}) ישן מ-{c.Years} שנים. ייתכן שהשנה זוהתה בטעות.",
        CheckCodes.AllocationMissing =>
            $"הסכום לפני מע״מ גבוה מ-{Money(c.Threshold)} ואין מספר הקצאה. בלי מספר הקצאה לא ניתן לקזז את המע״מ.",
        CheckCodes.VatMissing => "לא הוזן מע״מ, ייכלל כ־0.",
        CheckCodes.DuplicateInvoice => "נראה שהחשבונית כבר נשמרה.",
        _ => throw new ArgumentOutOfRangeException(nameof(c), c.Code, "Unknown check code."),
    };

    /// <summary>The text of a stored finding, or null for a code this version doesn't know.</summary>
    private static string? MessageOrNull(ExtractionCheck c) => CheckCodes.All.Contains(c.Code) ? Message(c) : null;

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

    private static string Money(decimal? value) => (value ?? 0m).ToString("N2", CultureInfo.InvariantCulture);
}
