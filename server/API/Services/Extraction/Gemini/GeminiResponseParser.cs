using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using API.DTOs.Ocr;

namespace API.Services.Extraction.Gemini;

/// <summary>
/// Turns a raw <c>generateContent</c> response body into <see cref="ExtractedData"/>.
/// Pure (no I/O), so it can be tested against recorded responses such as
/// <c>Samples/generate-content-response.json</c>.
/// </summary>
public static class GeminiResponseParser
{
    private static readonly JsonSerializerOptions PayloadJsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
    };

    private static readonly string[] FallbackDateFormats =
        ["yyyy-MM-dd", "dd/MM/yyyy", "d/M/yyyy", "dd.MM.yyyy", "d.M.yyyy", "dd-MM-yyyy", "dd/MM/yy", "d/M/yy"];

    /// <exception cref="InvoiceExtractionException">The response is blocked, truncated or not valid JSON.</exception>
    public static ExtractedData Parse(string responseBody)
    {
        var payloadJson = ExtractPayloadJson(responseBody);

        GeminiInvoicePayload? payload;
        try
        {
            payload = JsonSerializer.Deserialize<GeminiInvoicePayload>(payloadJson, PayloadJsonOptions);
        }
        catch (JsonException ex)
        {
            throw new InvoiceExtractionException("Gemini returned output that does not match the invoice schema.", inner: ex);
        }

        if (payload is null)
            throw new InvoiceExtractionException("Gemini returned an empty invoice payload.");

        return Map(payload);
    }

    /// <summary>Returns the model's JSON text from the first candidate, skipping "thought" parts.</summary>
    public static string ExtractPayloadJson(string responseBody)
    {
        JsonDocument doc;
        try
        {
            doc = JsonDocument.Parse(responseBody);
        }
        catch (JsonException ex)
        {
            throw new InvoiceExtractionException("Gemini response is not valid JSON.", inner: ex);
        }

        using (doc)
        {
            var root = doc.RootElement;

            if (!root.TryGetProperty("candidates", out var candidates) ||
                candidates.ValueKind != JsonValueKind.Array || candidates.GetArrayLength() == 0)
            {
                var blockReason = root.TryGetProperty("promptFeedback", out var feedback) &&
                                  feedback.TryGetProperty("blockReason", out var reason)
                    ? reason.GetString()
                    : null;
                throw new InvoiceExtractionException(
                    blockReason is null
                        ? "Gemini returned no candidates."
                        : $"Gemini blocked the request (blockReason={blockReason}).");
            }

            var candidate = candidates[0];
            var finishReason = candidate.TryGetProperty("finishReason", out var fr) ? fr.GetString() : null;
            if (finishReason is not null && finishReason != "STOP")
                throw new InvoiceExtractionException($"Gemini did not finish normally (finishReason={finishReason}).");

            var text = new StringBuilder();
            if (candidate.TryGetProperty("content", out var content) &&
                content.TryGetProperty("parts", out var parts) && parts.ValueKind == JsonValueKind.Array)
            {
                foreach (var part in parts.EnumerateArray())
                {
                    var isThought = part.TryGetProperty("thought", out var thought) && thought.ValueKind == JsonValueKind.True;
                    if (!isThought && part.TryGetProperty("text", out var t) && t.ValueKind == JsonValueKind.String)
                        text.Append(t.GetString());
                }
            }

            var json = StripCodeFence(text.ToString());
            if (string.IsNullOrWhiteSpace(json))
                throw new InvoiceExtractionException("Gemini returned an empty response.");

            return json;
        }
    }

    private static ExtractedData Map(GeminiInvoicePayload p)
    {
        var data = new ExtractedData
        {
            InvoiceNumber = NullIfBlank(p.InvoiceNumber),
            SupplierName = NullIfBlank(p.SupplierName),
            SupplierTaxId = DigitsOrNull(p.SupplierTaxId),
            Currency = NormalizeCurrency(p.Currency),
            Subtotal = p.Subtotal,
            VatAmount = p.VatAmount,
            Total = p.Total,
        };

        var rawDate = NullIfBlank(p.InvoiceDate);
        if (rawDate is not null)
        {
            if (DateOnly.TryParseExact(rawDate, FallbackDateFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
                data.InvoiceDate = date;
            else
                data.Warnings.Add($"תאריך החשבונית שזוהה (\"{rawDate}\") אינו בפורמט מוכר.");
        }

        var lineNo = 0;
        foreach (var raw in p.Items ?? [])
        {
            var name = NullIfBlank(raw.Name);
            if (name is null && raw.UnitPrice is null && raw.LineTotal is null)
                continue;

            lineNo++;
            data.Items.Add(MapItem(raw, name ?? string.Empty, lineNo, data.Warnings));
        }

        return data;
    }

    private static ExtractedItemDto MapItem(GeminiInvoiceItem raw, string name, int lineNo, List<string> warnings)
    {
        var quantity = raw.Quantity is > 0 ? raw.Quantity.Value : 1m;
        var unitPrice = raw.UnitPrice
                        ?? (raw.LineTotal is { } lt ? Math.Round(lt / quantity, 2, MidpointRounding.AwayFromZero) : (decimal?)null);

        if (unitPrice is null)
        {
            warnings.Add($"שורה {lineNo}: לא זוהה מחיר.");
            unitPrice = 0m;
        }

        if (quantity == decimal.Truncate(quantity) && quantity <= int.MaxValue)
        {
            return new ExtractedItemDto
            {
                Name = name,
                Quantity = (int)quantity,
                UnitPrice = unitPrice.Value,
                LineTotal = raw.LineTotal,
            };
        }

        // InvoiceItem.Quantity is an integer. Keep the money right by saving a fractional
        // quantity (e.g. 1.5 kg) as one unit priced at the line amount.
        var lineAmount = raw.LineTotal ?? Math.Round(unitPrice.Value * quantity, 2, MidpointRounding.AwayFromZero);
        warnings.Add($"שורה {lineNo}: כמות לא שלמה ({quantity.ToString(CultureInfo.InvariantCulture)}) נשמרה ככמות 1 במחיר השורה.");
        return new ExtractedItemDto
        {
            Name = $"{name} (×{quantity.ToString(CultureInfo.InvariantCulture)})",
            Quantity = 1,
            UnitPrice = lineAmount,
            LineTotal = lineAmount,
        };
    }

    private static string StripCodeFence(string text)
    {
        var trimmed = text.Trim();
        if (!trimmed.StartsWith("```"))
            return trimmed;

        var firstNewline = trimmed.IndexOf('\n');
        var lastFence = trimmed.LastIndexOf("```", StringComparison.Ordinal);
        return firstNewline >= 0 && lastFence > firstNewline
            ? trimmed[(firstNewline + 1)..lastFence].Trim()
            : trimmed.Trim('`').Trim();
    }

    private static string? NullIfBlank(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string? DigitsOrNull(string? value)
    {
        if (value is null) return null;
        var digits = new string(value.Where(char.IsAsciiDigit).ToArray());
        return digits.Length == 0 ? null : digits;
    }

    private static string? NormalizeCurrency(string? value)
    {
        var v = NullIfBlank(value);
        return v switch
        {
            null => null,
            "₪" or "NIS" or "nis" or "ש\"ח" or "ש״ח" or "שח" => "ILS",
            "$" => "USD",
            "€" => "EUR",
            _ => v.ToUpperInvariant()
        };
    }

    // Shape requested via GeminiRequestFactory.ResponseSchema().
    private sealed class GeminiInvoicePayload
    {
        public string? InvoiceNumber { get; set; }
        public string? InvoiceDate { get; set; }
        public string? SupplierName { get; set; }
        public string? SupplierTaxId { get; set; }
        public string? Currency { get; set; }
        public decimal? Subtotal { get; set; }
        public decimal? VatAmount { get; set; }
        public decimal? Total { get; set; }
        public List<GeminiInvoiceItem>? Items { get; set; }
    }

    private sealed class GeminiInvoiceItem
    {
        public string? Name { get; set; }
        public decimal? Quantity { get; set; }
        public decimal? UnitPrice { get; set; }
        public decimal? LineTotal { get; set; }
    }
}
