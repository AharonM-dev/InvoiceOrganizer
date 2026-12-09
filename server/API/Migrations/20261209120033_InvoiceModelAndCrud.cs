using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace API.Migrations
{
    /// <inheritdoc />
    public partial class InvoiceModelAndCrud : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_InvoiceItems_Categories_CategoryId",
                table: "InvoiceItems");

            migrationBuilder.DropIndex(
                name: "IX_Suppliers_UserId",
                table: "Suppliers");

            migrationBuilder.AddColumn<string>(
                name: "DealerType",
                table: "Suppliers",
                type: "TEXT",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "DefaultCategoryId",
                table: "Suppliers",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "TaxId",
                table: "Suppliers",
                type: "TEXT",
                maxLength: 9,
                nullable: true);

            // SupNum (int) → TaxId (string), copied before SupNum is dropped. Left-padded to 9 digits, so a
            // tax id that lost its leading zero as an int gets it back (12345678 → "012345678"). 0 meant
            // "unknown" and becomes NULL. A value longer than 9 digits (never a valid tax id) is kept as is.
            migrationBuilder.Sql("""
                UPDATE "Suppliers" SET "TaxId" =
                    CASE
                        WHEN "SupNum" <= 0 THEN NULL
                        WHEN length(CAST("SupNum" AS TEXT)) >= 9 THEN CAST("SupNum" AS TEXT)
                        ELSE substr('000000000' || CAST("SupNum" AS TEXT), -9)
                    END;
                """);

            migrationBuilder.DropColumn(
                name: "SupNum",
                table: "Suppliers");

            // Today's Total is the sum of the lines: it becomes ItemsTotal, values untouched. The new Total
            // is the amount printed on the document, unknown for existing rows, so it starts as NULL.
            migrationBuilder.RenameColumn(
                name: "Total",
                table: "Invoices",
                newName: "ItemsTotal");

            migrationBuilder.AddColumn<decimal>(
                name: "Total",
                table: "Invoices",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AllocationNumber",
                table: "Invoices",
                type: "TEXT",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "CategoryId",
                table: "Invoices",
                type: "INTEGER",
                nullable: true);

            // Existing invoices are all in shekels.
            migrationBuilder.AddColumn<string>(
                name: "Currency",
                table: "Invoices",
                type: "TEXT",
                maxLength: 3,
                nullable: false,
                defaultValue: "ILS");

            migrationBuilder.AddColumn<string>(
                name: "DocumentType",
                table: "Invoices",
                type: "TEXT",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "DueDate",
                table: "Invoices",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsPaid",
                table: "Invoices",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            // Every existing invoice was saved through the review screen, i.e. approved by the user.
            migrationBuilder.AddColumn<string>(
                name: "Status",
                table: "Invoices",
                type: "TEXT",
                maxLength: 20,
                nullable: false,
                defaultValue: "Approved");

            migrationBuilder.AddColumn<decimal>(
                name: "Subtotal",
                table: "Invoices",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "UploadedDocumentId",
                table: "Invoices",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "VatAmount",
                table: "Invoices",
                type: "TEXT",
                nullable: true);

            // Link each existing invoice to the upload it was saved from (same owner, same stored file).
            // Invoices older than the UploadedDocuments table have no match and keep only their FilePath.
            migrationBuilder.Sql("""
                UPDATE "Invoices" SET "UploadedDocumentId" = (
                    SELECT d."Id" FROM "UploadedDocuments" AS d
                    WHERE d."FilePath" = "Invoices"."FilePath" AND d."UserId" = "Invoices"."UserId"
                    ORDER BY d."Id" DESC
                    LIMIT 1)
                WHERE "FilePath" IS NOT NULL;
                """);

            // int → decimal. SQLite rebuilds the table and copies every row; 3 becomes "3".
            migrationBuilder.AlterColumn<decimal>(
                name: "Quantity",
                table: "InvoiceItems",
                type: "TEXT",
                nullable: false,
                oldClrType: typeof(int),
                oldType: "INTEGER");

            migrationBuilder.AlterColumn<int>(
                name: "CategoryId",
                table: "InvoiceItems",
                type: "INTEGER",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "INTEGER");

            migrationBuilder.CreateIndex(
                name: "IX_Suppliers_DefaultCategoryId",
                table: "Suppliers",
                column: "DefaultCategoryId");

            migrationBuilder.CreateIndex(
                name: "IX_Suppliers_UserId_TaxId",
                table: "Suppliers",
                columns: new[] { "UserId", "TaxId" });

            migrationBuilder.CreateIndex(
                name: "IX_Invoices_CategoryId",
                table: "Invoices",
                column: "CategoryId");

            migrationBuilder.CreateIndex(
                name: "IX_Invoices_UploadedDocumentId",
                table: "Invoices",
                column: "UploadedDocumentId");

            migrationBuilder.AddForeignKey(
                name: "FK_InvoiceItems_Categories_CategoryId",
                table: "InvoiceItems",
                column: "CategoryId",
                principalTable: "Categories",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Invoices_Categories_CategoryId",
                table: "Invoices",
                column: "CategoryId",
                principalTable: "Categories",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Invoices_UploadedDocuments_UploadedDocumentId",
                table: "Invoices",
                column: "UploadedDocumentId",
                principalTable: "UploadedDocuments",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_Suppliers_Categories_DefaultCategoryId",
                table: "Suppliers",
                column: "DefaultCategoryId",
                principalTable: "Categories",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_InvoiceItems_Categories_CategoryId",
                table: "InvoiceItems");

            migrationBuilder.DropForeignKey(
                name: "FK_Invoices_Categories_CategoryId",
                table: "Invoices");

            migrationBuilder.DropForeignKey(
                name: "FK_Invoices_UploadedDocuments_UploadedDocumentId",
                table: "Invoices");

            migrationBuilder.DropForeignKey(
                name: "FK_Suppliers_Categories_DefaultCategoryId",
                table: "Suppliers");

            migrationBuilder.DropIndex(
                name: "IX_Suppliers_DefaultCategoryId",
                table: "Suppliers");

            migrationBuilder.DropIndex(
                name: "IX_Suppliers_UserId_TaxId",
                table: "Suppliers");

            migrationBuilder.DropIndex(
                name: "IX_Invoices_CategoryId",
                table: "Invoices");

            migrationBuilder.DropIndex(
                name: "IX_Invoices_UploadedDocumentId",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "DealerType",
                table: "Suppliers");

            migrationBuilder.DropColumn(
                name: "DefaultCategoryId",
                table: "Suppliers");

            // Best effort: a tax id goes back to an int (its leading zeros are lost again).
            migrationBuilder.AddColumn<int>(
                name: "SupNum",
                table: "Suppliers",
                type: "INTEGER",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.Sql("""
                UPDATE "Suppliers" SET "SupNum" = COALESCE(CAST("TaxId" AS INTEGER), 0);
                """);

            migrationBuilder.DropColumn(
                name: "TaxId",
                table: "Suppliers");

            migrationBuilder.DropColumn(
                name: "AllocationNumber",
                table: "Invoices");

            // Lines that relied on the invoice's default category get it back as their own.
            migrationBuilder.Sql("""
                UPDATE "InvoiceItems" SET "CategoryId" = (
                    SELECT i."CategoryId" FROM "Invoices" AS i WHERE i."Id" = "InvoiceItems"."InvoiceId")
                WHERE "CategoryId" IS NULL;
                """);

            migrationBuilder.DropColumn(
                name: "CategoryId",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "Currency",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "DocumentType",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "DueDate",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "IsPaid",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "Status",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "Subtotal",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "UploadedDocumentId",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "VatAmount",
                table: "Invoices");

            migrationBuilder.DropColumn(
                name: "Total",
                table: "Invoices");

            migrationBuilder.RenameColumn(
                name: "ItemsTotal",
                table: "Invoices",
                newName: "Total");

            // Fractional quantities are truncated (the old column is an integer).
            migrationBuilder.AlterColumn<int>(
                name: "Quantity",
                table: "InvoiceItems",
                type: "INTEGER",
                nullable: false,
                oldClrType: typeof(decimal),
                oldType: "TEXT");

            migrationBuilder.AlterColumn<int>(
                name: "CategoryId",
                table: "InvoiceItems",
                type: "INTEGER",
                nullable: false,
                defaultValue: 0,
                oldClrType: typeof(int),
                oldType: "INTEGER",
                oldNullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Suppliers_UserId",
                table: "Suppliers",
                column: "UserId");

            migrationBuilder.AddForeignKey(
                name: "FK_InvoiceItems_Categories_CategoryId",
                table: "InvoiceItems",
                column: "CategoryId",
                principalTable: "Categories",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
