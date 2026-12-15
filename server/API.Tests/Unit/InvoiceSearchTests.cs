using API.Services.Invoices;

namespace API.Tests.Unit;

public class InvoiceSearchTests
{
    [Theory]
    [InlineData("1,234.50", "1234.50")]
    [InlineData("1,234", "1234.00")]
    [InlineData("₪1,234.5", "1234.50")]
    [InlineData("1,234,567.8", "1234567.80")]
    [InlineData("1234.5", "1234.50")]
    [InlineData("450", "450.00")]
    [InlineData(" ₪ 99.9 ", "99.90")]
    [InlineData("12.345", "12.35")] // rounded to agorot
    [InlineData("-50", "-50.00")]   // a credit note
    [InlineData(".5", "0.50")]
    [InlineData("450.", "450.00")]
    [InlineData("+450", "450.00")]
    public void A_number_is_read_as_an_amount_in_agorot(string text, string expected)
    {
        Assert.Equal(decimal.Parse(expected, System.Globalization.CultureInfo.InvariantCulture), InvoiceSearch.ParseAmount(text));
    }

    [Theory]
    [InlineData("INV-100")]
    [InlineData("ספק")]
    [InlineData("1.2.3")]
    [InlineData("1,23")]      // a comma only between groups of three (T-8 b)
    [InlineData("12,34,567")]
    [InlineData("1234,5")]
    [InlineData(",123")]
    [InlineData(".")]
    [InlineData("-")]
    public void Text_is_not_an_amount(string text)
    {
        Assert.Null(InvoiceSearch.ParseAmount(text));
    }

    [Theory]
    [InlineData("ACME Office", "acme office")]
    [InlineData("CAFÉ Noir", "cafÉ noir")]     // A–Z only, as SQLite's lower() (T-8 a)
    [InlineData("ספק ירוק", "ספק ירוק")]
    [InlineData("INV-2025/7", "inv-2025/7")]
    public void Only_A_to_Z_are_lower_cased(string text, string expected)
    {
        Assert.Equal(expected, InvoiceSearch.LowerAsciiLetters(text));
    }
}
