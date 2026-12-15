using API.Services.Invoices;

namespace API.Tests.Unit;

public class InvoiceSearchTests
{
    [Theory]
    [InlineData("1,234.50", "1234.50")]
    [InlineData("1234.5", "1234.50")]
    [InlineData("450", "450.00")]
    [InlineData(" ₪ 99.9 ", "99.90")]
    [InlineData("12.345", "12.35")] // rounded to agorot
    [InlineData("-50", "-50.00")]   // a credit note
    public void A_number_is_read_as_an_amount_in_agorot(string text, string expected)
    {
        Assert.Equal(decimal.Parse(expected, System.Globalization.CultureInfo.InvariantCulture), InvoiceSearch.ParseAmount(text));
    }

    [Theory]
    [InlineData("INV-100")]
    [InlineData("ספק")]
    [InlineData("1.2.3")]
    public void Text_is_not_an_amount(string text)
    {
        Assert.Null(InvoiceSearch.ParseAmount(text));
    }
}
