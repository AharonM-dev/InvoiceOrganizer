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
    [InlineData("464", "463.995", "464.995")]      // a whole number: its shekel (B9)
    [InlineData("1,179", "1178.995", "1179.995")]
    [InlineData("0", "-0.005", "0.995")]
    [InlineData("-50", "-50.995", "-49.995")]      // a credit note: down to −50.99
    [InlineData("464.5", "464.495", "464.505")]    // a decimal point: exact to the agora
    [InlineData("450.", "449.995", "450.005")]
    public void A_number_finds_its_shekel_when_whole_and_its_agora_otherwise(string text, string low, string high)
    {
        var range = InvoiceSearch.ParseAmountRange(text);
        Assert.NotNull(range);
        Assert.Equal(decimal.Parse(low, System.Globalization.CultureInfo.InvariantCulture), range.Low);
        Assert.Equal(decimal.Parse(high, System.Globalization.CultureInfo.InvariantCulture), range.High);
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
        Assert.Null(InvoiceSearch.ParseAmountRange(text));
    }
}
