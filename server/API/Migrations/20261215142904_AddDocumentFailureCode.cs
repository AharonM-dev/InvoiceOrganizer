using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace API.Migrations
{
    /// <summary>
    /// T-5 part 1 (D-22): stores why extraction failed as a code, so the waiting list stops matching message text.
    /// </summary>
    public partial class AddDocumentFailureCode : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "FailureCode",
                table: "UploadedDocuments",
                type: "TEXT",
                maxLength: 40,
                nullable: true);

            // Failed rows so far stored only the user message: recognise the two specific failures by their
            // messages' openings, as the waiting list did until now; anything else is "unreadable".
            migrationBuilder.Sql("""
                UPDATE "UploadedDocuments"
                SET "FailureCode" = CASE
                    WHEN instr("ProcessingError", 'סוג הקובץ אינו נתמך') = 1 THEN 'unsupported-file'
                    WHEN instr("ProcessingError", 'שירות החילוץ האוטומטי אינו זמין') = 1 THEN 'service-unavailable'
                    ELSE 'unreadable'
                END
                WHERE "OcrStatus" = 'Failed';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "FailureCode",
                table: "UploadedDocuments");
        }
    }
}
