using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace API.Services.Invoices;

/// <summary>
/// Rules every saved invoice must meet, whatever screen it comes from. Pure: ownership of the
/// supplier and categories is checked by the caller against the database.
/// Error keys are the field names the client maps to labels; messages are user-facing (Hebrew).
/// </summary>
public static class InvoiceInputValidator
{
    public const int MaxInvoiceNumberLength = 50;
    public const int MaxAllocationNumberLength = 20;

    public static ModelStateDictionary Validate(InvoiceInput input)
    {
        var errors = new ModelStateDictionary();

        if (input.InvoiceDate == null)
            errors.AddModelError(nameof(InvoiceInput.InvoiceDate), "יש להזין תאריך חשבונית.");

        if (string.IsNullOrWhiteSpace(input.InvoiceNumber))
            errors.AddModelError(nameof(InvoiceInput.InvoiceNumber), "יש להזין מספר חשבונית.");
        else if (input.InvoiceNumber.Trim().Length > MaxInvoiceNumberLength)
            errors.AddModelError(nameof(InvoiceInput.InvoiceNumber), $"מספר החשבונית ארוך מ-{MaxInvoiceNumberLength} תווים.");

        if (!string.IsNullOrWhiteSpace(input.Currency) &&
            !(input.Currency.Trim().Length == 3 && input.Currency.Trim().All(char.IsAsciiLetter)))
            errors.AddModelError(nameof(InvoiceInput.Currency), "קוד מטבע לא תקין (שלוש אותיות, למשל ILS).");

        if (input.AllocationNumber?.Trim().Length > MaxAllocationNumberLength)
            errors.AddModelError(nameof(InvoiceInput.AllocationNumber), $"מספר ההקצאה ארוך מ-{MaxAllocationNumberLength} תווים.");

        if (input.DueDate is { } due && input.InvoiceDate is { } date && due < date)
            errors.AddModelError(nameof(InvoiceInput.DueDate), "תאריך הפירעון מוקדם מתאריך החשבונית.");

        var items = input.Items;
        if (items.Count == 0)
            errors.AddModelError(nameof(InvoiceInput.Items), "יש לכלול לפחות פריט אחד.");
        else if (items.Any(i => string.IsNullOrWhiteSpace(i.Name)))
            errors.AddModelError(nameof(InvoiceInput.Items), "יש להזין שם לכל פריט.");
        else if (items.Any(i => i.UnitPrice == null))
            errors.AddModelError(nameof(InvoiceInput.Items), "יש להזין מחיר ליחידה לכל פריט.");
        else if (items.Any(i => i.Quantity is not > 0))
            errors.AddModelError(nameof(InvoiceInput.Items), "הכמות בכל פריט חייבת להיות גדולה מ-0.");
        else if (input.CategoryId == null && items.Any(i => i.CategoryId == null))
            errors.AddModelError(nameof(InvoiceInput.Items), "יש לבחור קטגוריה לכל פריט, או קטגוריה לחשבונית כולה.");

        return errors;
    }
}
