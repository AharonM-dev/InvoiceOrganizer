using System.Globalization;
using System.Linq.Expressions;
using System.Text.RegularExpressions;
using API.DTOs;
using API.Entities;
using API.Services.Periods;

namespace API.Services.Invoices;

/// <summary>
/// The filters of the invoice search (spec §4.2). Everything translates to SQL, so the page and the summary
/// are both counted in the database.
/// </summary>
public static partial class InvoiceSearch
{
    /// <summary>Rows per page: the screen's "עוד 20".</summary>
    public const int PageSize = 20;

    /// <summary>
    /// Keeps the invoices that match every part of <paramref name="query"/>. <paramref name="period"/> is the
    /// span of <see cref="InvoiceSearchQuery.Period"/>, which depends on the user's setting.
    /// </summary>
    public static IQueryable<Invoice> Matching(this IQueryable<Invoice> invoices, InvoiceSearchQuery query, PeriodSpan? period)
    {
        if (!string.IsNullOrWhiteSpace(query.Q))
            invoices = invoices.Where(MatchesText(query.Q.Trim()));
        if (period is { } p)
            invoices = invoices.Where(i => i.InvoiceDate >= p.Start && i.InvoiceDate <= p.End);
        if (query.SupplierId is { } supplierId)
            invoices = invoices.Where(i => i.SupplierId == supplierId);
        if (query.CategoryId is { } categoryId)
            invoices = invoices.Where(i => i.CategoryId == categoryId);
        if (query.NoCategory)
            invoices = invoices.Where(i => i.CategoryId == null);
        if (query.From is { } from)
            invoices = invoices.Where(i => i.InvoiceDate >= from);
        if (query.To is { } to)
            invoices = invoices.Where(i => i.InvoiceDate <= to);
        return invoices;
    }

    /// <summary>
    /// The supplier's name or the invoice number contains <paramref name="text"/>, or, when it reads as a number,
    /// the invoice's amount (<see cref="InvoiceAmounts.Total"/>) is that number to the agorot.
    /// </summary>
    /// <remarks>
    /// Both sides are lower-cased, because <c>Contains</c> on SQLite is case-sensitive for Latin letters. SQLite's
    /// <c>lower()</c> folds A–Z only, so the term is folded the same way (<see cref="LowerAsciiLetters"/>): "CAFÉ"
    /// finds "CAFÉ Noir" and "café" finds "Café", but an accented capital doesn't match its small letter. That covers
    /// Latin names and numbers (Hebrew has no case).
    /// </remarks>
    public static Expression<Func<Invoice, bool>> MatchesText(string text)
    {
        var term = LowerAsciiLetters(text);
        Expression<Func<Invoice, bool>> byText = i =>
            i.Supplier.Name.ToLower().Contains(term) || i.InvoiceNumber.ToLower().Contains(term);

        if (ParseAmount(text) is not { } amount)
            return byText;

        // i => byText(i) || (low <= Total(i) && Total(i) < high), with the amount rule invoked, not written again.
        var invoice = byText.Parameters[0];
        var total = Expression.Invoke(InvoiceAmounts.Total, invoice);
        var range = Expression.Constant(new AmountRange(amount - HalfAgora, amount + HalfAgora));
        var inRange = Expression.AndAlso(
            Expression.GreaterThanOrEqual(total, Expression.Property(range, nameof(AmountRange.Low))),
            Expression.LessThan(total, Expression.Property(range, nameof(AmountRange.High))));
        return Expression.Lambda<Func<Invoice, bool>>(Expression.OrElse(byText.Body, inRange), invoice);
    }

    /// <summary>
    /// The amount <paramref name="text"/> stands for, rounded to agorot (<c>1,234.5</c> → 1234.50), or null when
    /// it isn't a number. A whole number is a whole amount: "450" is 450.00, never part of 4,500.00. A comma is read
    /// only as a thousands separator between groups of three digits, so "1,23" is not an amount (it is searched as
    /// text only).
    /// </summary>
    public static decimal? ParseAmount(string text)
    {
        var number = text.Replace("₪", "").Trim();
        return AmountPattern().IsMatch(number)
               && decimal.TryParse(number, NumberStyles.Number, CultureInfo.InvariantCulture, out var amount)
            ? Math.Round(amount, 2, MidpointRounding.AwayFromZero)
            : null;
    }

    /// <summary>
    /// An optional sign, digits optionally grouped by commas in threes (<c>1,234</c>), then optionally a decimal part
    /// (<c>.5</c> and <c>450.</c> too); at least one digit.
    /// </summary>
    [GeneratedRegex(@"^(?=\D*\d)[-+]?(?:\d{1,3}(?:,\d{3})+|\d*)(?:\.\d*)?$")]
    private static partial Regex AmountPattern();

    /// <summary>Lower-cases A–Z only and leaves every other character as it is, as SQLite's <c>lower()</c> does.</summary>
    public static string LowerAsciiLetters(string text) =>
        string.Create(text.Length, text, static (chars, source) =>
        {
            for (var i = 0; i < source.Length; i++)
                chars[i] = char.IsAsciiLetterUpper(source[i]) ? (char)(source[i] | 0x20) : source[i];
        });

    private const decimal HalfAgora = 0.005m;

    /// <summary>Read through a property, so EF sends the bounds as parameters.</summary>
    private sealed record AmountRange(decimal Low, decimal High);
}
