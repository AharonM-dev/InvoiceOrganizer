using System.Linq.Expressions;
using API.Entities;

namespace API.Services.Invoices;

/// <summary>
/// The one rule for which invoices count in a summed figure and what amount each adds (spec §5.1):
/// only approved invoices count, and the amount is the document's reviewed total including VAT,
/// not the sum of its lines. The expressions translate to SQL, so they can be used inside queries.
/// </summary>
public static class InvoiceAmounts
{
    /// <summary>
    /// Amount including VAT: the document's <see cref="Invoice.Total"/>; else <see cref="Invoice.Subtotal"/>
    /// + <see cref="Invoice.VatAmount"/> when both are known; else <see cref="Invoice.ItemsTotal"/>.
    /// A total is not required on save yet, so the fallbacks keep such invoices in the sums.
    /// </summary>
    public static readonly Expression<Func<Invoice, decimal>> Total = i =>
        i.Total ?? (i.Subtotal != null && i.VatAmount != null
            ? i.Subtotal.Value + i.VatAmount.Value
            : i.ItemsTotal);

    /// <summary>VAT as printed; an invoice without VAT adds 0.</summary>
    public static readonly Expression<Func<Invoice, decimal>> Vat = i => i.VatAmount ?? 0m;

    /// <summary>Amount before VAT: <see cref="Total"/> − <see cref="Vat"/>, so without VAT it equals the total.</summary>
    // Declared after Total and Vat: static fields initialize in textual order.
    public static readonly Expression<Func<Invoice, decimal>> PreVat = Subtract(Total, Vat);

    /// <summary>Keeps only the invoices that count in summed figures: approved ones.</summary>
    public static IQueryable<Invoice> WhereCounted(this IQueryable<Invoice> invoices) =>
        invoices.Where(i => i.Status == InvoiceStatus.Approved);

    /// <summary>Builds <c>i => left(i) - right(i)</c>, so the total rule is written only once.</summary>
    private static Expression<Func<Invoice, decimal>> Subtract(
        Expression<Func<Invoice, decimal>> left, Expression<Func<Invoice, decimal>> right)
    {
        var invoice = left.Parameters[0];
        var rightBody = new ReplaceParameter(right.Parameters[0], invoice).Visit(right.Body);
        return Expression.Lambda<Func<Invoice, decimal>>(Expression.Subtract(left.Body, rightBody), invoice);
    }

    private sealed class ReplaceParameter(ParameterExpression from, ParameterExpression to) : ExpressionVisitor
    {
        protected override Expression VisitParameter(ParameterExpression node) => node == from ? to : node;
    }
}
