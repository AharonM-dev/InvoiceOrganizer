namespace API.Services;

/// <summary>Normalization of Israeli company / business numbers (ח.פ / ע.מ) as stored in <c>Supplier.TaxId</c>.</summary>
public static class TaxIds
{
    public const int Length = 9;

    /// <summary>
    /// Digits only, left-padded to 9 so leading zeros survive ("51-234 567" → "051234567").
    /// Dashes and spaces are ignored. Returns null for a blank value or one that is not 1–9 digits.
    /// </summary>
    public static string? Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        var digits = new string(value.Where(c => !char.IsWhiteSpace(c) && c != '-').ToArray());
        if (digits.Length is 0 or > Length || !digits.All(char.IsAsciiDigit))
            return null;

        return digits.PadLeft(Length, '0');
    }

    /// <summary>True for a blank value (no tax id) or one that <see cref="Normalize"/> accepts.</summary>
    public static bool IsBlankOrValid(string? value) =>
        string.IsNullOrWhiteSpace(value) || Normalize(value) is not null;
}
