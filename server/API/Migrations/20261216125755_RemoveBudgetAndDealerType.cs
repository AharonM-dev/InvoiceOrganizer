using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace API.Migrations
{
    /// <summary>
    /// R8.2: drops the monthly budget (G1-02) and the supplier's dealer type (G2-08, G4-04), which the product no
    /// longer has. Every other column and row is kept.
    /// </summary>
    public partial class RemoveBudgetAndDealerType : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "MonthlyBudget",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "DealerType",
                table: "Suppliers");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "MonthlyBudget",
                table: "Users",
                type: "TEXT",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<string>(
                name: "DealerType",
                table: "Suppliers",
                type: "TEXT",
                maxLength: 20,
                nullable: true);
        }
    }
}
