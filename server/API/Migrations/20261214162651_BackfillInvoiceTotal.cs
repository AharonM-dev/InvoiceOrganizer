using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace API.Migrations
{
    /// <summary>
    /// Data only: summed figures now read the document's <c>Total</c> (spec §5.1), and invoices saved before
    /// the document totals existed have none. Their <c>Total</c> is filled from <c>ItemsTotal</c> (the lines,
    /// often before VAT); their VAT stays unknown. Rows that have both <c>Subtotal</c> and <c>VatAmount</c>
    /// are left alone: <c>InvoiceAmounts.Total</c> already sums those two, which this copy would contradict.
    /// </summary>
    public partial class BackfillInvoiceTotal : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // A plain column copy: the decimal text is kept exactly, with no floating-point arithmetic in SQL.
            migrationBuilder.Sql("""
                UPDATE "Invoices"
                SET "Total" = "ItemsTotal"
                WHERE "Total" IS NULL
                  AND ("Subtotal" IS NULL OR "VatAmount" IS NULL);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Nothing to undo: a filled-in Total cannot be told apart from one the user typed,
            // and the schema did not change.
        }
    }
}
