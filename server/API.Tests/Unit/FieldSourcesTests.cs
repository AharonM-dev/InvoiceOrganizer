using API.DTOs;
using API.DTOs.Ocr;
using API.Entities;
using API.Services.Extraction;
using API.Services.Invoices;

namespace API.Tests.Unit;

public class FieldSourcesTests
{
    private static readonly DateOnly Today = new(2026, 12, 15);
    private const int SupplierId = 7;

    /// <summary>The invoice exactly as saved from <paramref name="extracted"/>, untouched.</summary>
    private static InvoiceDetailDto SavedAsExtracted(ExtractedData extracted) => new()
    {
        Id = 1,
        SupplierId = SupplierId,
        SupplierName = extracted.SupplierName,
        InvoiceNumber = extracted.InvoiceNumber!,
        InvoiceDate = extracted.InvoiceDate!.Value,
        DocumentType = extracted.DocumentType,
        Subtotal = extracted.Subtotal,
        VatAmount = extracted.VatAmount,
        Total = extracted.Total,
        Currency = extracted.Currency ?? Invoice.DefaultCurrency,
        AllocationNumber = extracted.AllocationNumber,
        DueDate = extracted.DueDate,
        Items = extracted.Items.Select((i, n) => new InvoiceItemDetailDto
        {
            Id = n + 1, Name = i.Name, UnitPrice = i.UnitPrice, Quantity = i.Quantity, CategoryId = 3,
        }).ToList(),
    };

    private static FieldSourcesDto Compare(Action<InvoiceDetailDto> edit, Action<ExtractedData>? extraction = null,
        string? supplierTaxId = "999999998")
    {
        var extracted = FakeInvoiceExtractor.CleanInvoice(Today);
        extraction?.Invoke(extracted);
        var saved = SavedAsExtracted(extracted);
        edit(saved);
        return FieldSources.Compare(saved, supplierTaxId, extracted);
    }

    [Fact]
    public void An_untouched_invoice_is_all_from_the_document_and_none_where_nothing_was_read()
    {
        var sources = Compare(_ => { });

        Assert.Equal(new FieldSourcesDto(
            Supplier: FieldSource.Document, InvoiceNumber: FieldSource.Document, InvoiceDate: FieldSource.Document,
            DocumentType: FieldSource.None, Subtotal: FieldSource.Document, VatAmount: FieldSource.Document,
            Total: FieldSource.Document, AllocationNumber: FieldSource.None, Currency: FieldSource.Document,
            DueDate: FieldSource.None, Items: FieldSource.Document), sources);
    }

    [Fact]
    public void Each_edited_field_is_marked_on_its_own()
    {
        Assert.Equal(FieldSource.Edited, Compare(i => i.InvoiceNumber = "DEMO-1002").InvoiceNumber);
        Assert.Equal(FieldSource.Edited, Compare(i => i.InvoiceDate = i.InvoiceDate.AddDays(1)).InvoiceDate);
        Assert.Equal(FieldSource.Edited, Compare(i => i.Subtotal = 711m).Subtotal);
        Assert.Equal(FieldSource.Edited, Compare(i => i.VatAmount = null).VatAmount); // removed
        Assert.Equal(FieldSource.Edited, Compare(i => i.Total = 900m).Total);
        Assert.Equal(FieldSource.Edited, Compare(i => i.Currency = "USD").Currency);

        var onlyTotal = Compare(i => i.Total = 900m);
        Assert.Equal((FieldSource.Document, FieldSource.Document), (onlyTotal.Subtotal, onlyTotal.InvoiceNumber));
    }

    [Fact]
    public void Values_typed_where_extraction_found_none_are_edits()
    {
        var sources = Compare(i =>
        {
            i.DocumentType = DocumentType.TaxInvoice;
            i.AllocationNumber = "123456789";
            i.DueDate = Today.AddDays(30);
        });

        Assert.Equal((FieldSource.Edited, FieldSource.Edited, FieldSource.Edited),
            (sources.DocumentType, sources.AllocationNumber, sources.DueDate));
    }

    [Fact]
    public void Values_are_compared_after_normalising()
    {
        var sources = Compare(
            i =>
            {
                i.InvoiceNumber = "DEMO-1001";      // read with spaces around it
                i.Total += 0.01m;                   // within rounding
                i.Currency = "ILS";                 // none read: saved as the default
                i.Items.Reverse();                  // same lines, another order
            },
            e =>
            {
                e.InvoiceNumber = "  DEMO-1001 ";
                e.Currency = null;
            });

        Assert.Equal((FieldSource.Document, FieldSource.Document, FieldSource.Document, FieldSource.Document),
            (sources.InvoiceNumber, sources.Total, sources.Currency, sources.Items));
        Assert.Equal(FieldSource.Edited, Compare(i => i.Total += 0.02m).Total);
    }

    [Theory]
    [InlineData("999999998", FieldSource.Document)]
    [InlineData("99-9999998", FieldSource.Document)] // stored with a dash: normalised
    [InlineData("123456782", FieldSource.Edited)]    // another supplier was chosen
    public void The_supplier_matches_by_tax_id(string savedTaxId, FieldSource expected)
    {
        Assert.Equal(expected, Compare(_ => { }, supplierTaxId: savedTaxId).Supplier);
    }

    [Fact]
    public void A_supplier_saved_without_a_tax_id_matches_by_name()
    {
        // Extraction read a tax id; the user's supplier has none and was picked by its name, untouched.
        Assert.Equal(FieldSource.Document, Compare(_ => { }, supplierTaxId: null).Supplier);
        Assert.Equal(FieldSource.Edited, Compare(i => i.SupplierName = "ספק אחר", supplierTaxId: null).Supplier);
    }

    [Fact]
    public void Without_a_tax_id_the_supplier_matches_by_id_or_by_name()
    {
        Assert.Equal(FieldSource.Document, Compare(_ => { }, e => e.SupplierTaxId = null, supplierTaxId: null).Supplier);
        Assert.Equal(FieldSource.Edited,
            Compare(i => i.SupplierName = "ספק אחר", e => e.SupplierTaxId = null, supplierTaxId: null).Supplier);
        Assert.Equal(FieldSource.Document, Compare(_ => { }, e => e.SupplierId = SupplierId, supplierTaxId: "123456782").Supplier);
        // Nothing read about the supplier: the one saved was the user's choice.
        Assert.Equal(FieldSource.Edited,
            Compare(_ => { }, e => { e.SupplierTaxId = null; e.SupplierName = null; }, supplierTaxId: null).Supplier);
    }

    [Fact]
    public void Lines_are_one_entry_any_change_is_an_edit()
    {
        Assert.Equal(FieldSource.Edited, Compare(i => i.Items[0].Name = "שם אחר").Items);
        Assert.Equal(FieldSource.Edited, Compare(i => i.Items[1].Quantity = 3m).Items);
        Assert.Equal(FieldSource.Edited, Compare(i => i.Items[2].UnitPrice = 23m).Items);
        Assert.Equal(FieldSource.Edited, Compare(i => i.Items.RemoveAt(0)).Items);
        Assert.Equal(FieldSource.Edited, Compare(i => i.Items.Add(new InvoiceItemDetailDto { Name = "נוסף", UnitPrice = 1m, Quantity = 1m })).Items);
        // A line's category is not extracted: changing it is not an edit.
        Assert.Equal(FieldSource.Document, Compare(i => i.Items[0].CategoryId = 9).Items);
    }

    [Fact]
    public void Repeated_lines_are_counted_not_just_found()
    {
        var a = new ExtractedItemDto { Name = "A", UnitPrice = 10m, Quantity = 1m };
        var b = new ExtractedItemDto { Name = "B", UnitPrice = 20m, Quantity = 1m };
        var extracted = FakeInvoiceExtractor.CleanInvoice(Today);
        extracted.Items = [a, a, b];
        var saved = SavedAsExtracted(extracted);
        saved.Items = [Line("A", 10m), Line("B", 20m), Line("B", 20m)];

        Assert.Equal(FieldSource.Edited, FieldSources.Compare(saved, "999999998", extracted).Items);

        saved.Items = [Line("B", 20m), Line("A", 10m), Line("A", 10m)];
        Assert.Equal(FieldSource.Document, FieldSources.Compare(saved, "999999998", extracted).Items);

        static InvoiceItemDetailDto Line(string name, decimal price) => new() { Name = name, UnitPrice = price, Quantity = 1m };
    }

    [Fact]
    public void An_extraction_with_no_list_of_lines_does_not_fail()
    {
        var extracted = FakeInvoiceExtractor.CleanInvoice(Today);
        var saved = SavedAsExtracted(extracted);

        extracted.Items = null!;
        Assert.Equal(FieldSource.Edited, FieldSources.Compare(saved, "999999998", extracted).Items);

        // One null line against one saved line: the counts match, so the lines themselves are compared.
        extracted.Items = [null!];
        saved.Items = [saved.Items[0]];
        Assert.Equal(FieldSource.Edited, FieldSources.Compare(saved, "999999998", extracted).Items);

        saved.Items = [];
        Assert.Equal(FieldSource.None, FieldSources.Compare(saved, "999999998", extracted).Items);
    }

    [Fact]
    public void Lines_added_where_none_were_read_are_an_edit()
    {
        var extracted = FakeInvoiceExtractor.CleanInvoice(Today);
        var saved = SavedAsExtracted(extracted);
        extracted.Items.Clear();

        Assert.Equal(FieldSource.Edited, FieldSources.Compare(saved, "999999998", extracted).Items);
    }
}
