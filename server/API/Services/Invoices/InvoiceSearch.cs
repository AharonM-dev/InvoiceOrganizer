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
    /// the invoice's amount (<see cref="InvoiceAmounts.Total"/>) is in that number's range (<see cref="ParseAmountRange"/>).
    /// </summary>
    /// <remarks>
    /// Both sides are lower-cased, because <c>Contains</c> on SQLite is case-sensitive for Latin letters. The
    /// database's <c>lower()</c> is the Unicode one registered on each connection (<see cref="API.Data.SqliteConnectionSetup"/>),
    /// so the term is folded the same way in C#: "CAFÉ" and "café" both find "Café" and "CAFÉ Noir" (T-14). Hebrew
    /// and digits have no case.
    /// </remarks>
    public static Expression<Func<Invoice, bool>> MatchesText(string text)
    {
        var term = text.ToLowerInvariant();
        Expression<Func<Invoice, bool>> byText = i =>
            i.Supplier.Name.ToLower().Contains(term) || i.InvoiceNumber.ToLower().Contains(term);

        if (ParseAmountRange(text) is not { } amountRange)
            return byText;

        // i => byText(i) || (low <= Total(i) && Total(i) < high), with the amount rule invoked, not written again.
        var invoice = byText.Parameters[0];
        var total = Expression.Invoke(InvoiceAmounts.Total, invoice);
        var range = Expression.Constant(amountRange);
        var inRange = Expression.AndAlso(
            Expression.GreaterThanOrEqual(total, Expression.Property(range, nameof(AmountRange.Low))),
            Expression.LessThan(total, Expression.Property(range, nameof(AmountRange.High))));
        return Expression.Lambda<Func<Invoice, bool>>(Expression.OrElse(byText.Body, inRange), invoice);
    }

    /// <summary>
    /// The amount <paramref name="text"/> stands for, rounded to agorot (<c>1,234.5</c> → 1234.50), or null when
    /// it isn't a number. A comma is read only as a thousands separator between groups of three digits, so "1,23" is
    /// not an amount (it is searched as text only).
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

    /// <summary>
    /// The totals <paramref name="text"/> finds, from <see cref="AmountRange.Low"/> up to but not including
    /// <see cref="AmountRange.High"/>, or null when it isn't a number (<see cref="ParseAmount"/>).
    /// <list type="bullet">
    /// <item>A number with a decimal point is exact to the agora: "464.5" finds 464.50, not 464.57.</item>
    /// <item>A whole number stands for its shekel: "464" finds 464.00 to 464.99, and "1179" finds 1,179.88. It is
    /// never part of a larger amount: "450" doesn't find 4,500.00. A negative one (a credit note) reaches down:
    /// "-50" finds −50.99 to −50.00.</item>
    /// </list>
    /// The half-agora margins keep a total that isn't rounded to agorot on the right side of each bound.
    /// </summary>
    public static AmountRange? ParseAmountRange(string text)
    {
        if (ParseAmount(text) is not { } amount)
            return null;
        if (text.Contains('.'))
            return new AmountRange(amount - HalfAgora, amount + HalfAgora);
        return amount >= 0
            ? new AmountRange(amount - HalfAgora, amount + 1 - HalfAgora)
            : new AmountRange(amount - 1 + HalfAgora, amount + HalfAgora);
    }

    private const decimal HalfAgora = 0.005m;

    /// <summary>A span of totals, low inclusive and high exclusive. Read through a property, so EF sends the bounds as parameters.</summary>
    public sealed record AmountRange(decimal Low, decimal High);
}
