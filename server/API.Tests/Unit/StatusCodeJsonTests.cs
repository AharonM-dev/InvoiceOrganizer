using System.Text.Json;
using API.DTOs.Documents;
using API.Entities;
using API.Services.Invoices;
using API.Services.Periods;

namespace API.Tests.Unit;

/// <summary>
/// The codes the redesign added go out in kebab-case, like the check and failure codes (D-20); the enums today's
/// client reads keep their names.
/// </summary>
public class StatusCodeJsonTests
{
    private static void AssertCode<T>(T value, string code)
    {
        Assert.Equal($"\"{code}\"", JsonSerializer.Serialize(value));
        Assert.Equal(value, JsonSerializer.Deserialize<T>($"\"{code}\""));
    }

    [Theory]
    [InlineData(WaitingStatus.Reading, "reading")]
    [InlineData(WaitingStatus.ToReview, "to-review")]
    [InlineData(WaitingStatus.Failed, "failed")]
    public void Waiting_status(WaitingStatus value, string code) => AssertCode(value, code);

    [Theory]
    [InlineData(PeriodState.Open, "open")]
    [InlineData(PeriodState.Ready, "ready")]
    [InlineData(PeriodState.AwaitingSend, "awaiting-send")]
    [InlineData(PeriodState.Sent, "sent")]
    [InlineData(PeriodState.NoInvoices, "no-invoices")]
    public void Period_state(PeriodState value, string code) => AssertCode(value, code);

    [Theory]
    [InlineData(PeriodChangeKind.Added, "added")]
    [InlineData(PeriodChangeKind.Fixed, "fixed")]
    [InlineData(PeriodChangeKind.Deleted, "deleted")]
    public void Period_change_kind(PeriodChangeKind value, string code) => AssertCode(value, code);

    [Theory]
    [InlineData(CategoryShareKind.Category, "category")]
    [InlineData(CategoryShareKind.Uncategorized, "uncategorized")]
    [InlineData(CategoryShareKind.Other, "other")]
    public void Category_share_kind(CategoryShareKind value, string code) => AssertCode(value, code);

    [Theory]
    [InlineData(FieldSource.Document, "document")]
    [InlineData(FieldSource.Edited, "edited")]
    [InlineData(FieldSource.None, "none")]
    public void Field_source(FieldSource value, string code) => AssertCode(value, code);

    [Fact]
    public void The_enums_todays_client_reads_keep_their_names()
    {
        AssertCode(InvoiceStatus.PendingReview, "PendingReview");
        AssertCode(DocumentType.TaxInvoice, "TaxInvoice");
        AssertCode(ReportingPeriodLength.TwoMonths, "TwoMonths");
    }
}
