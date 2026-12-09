namespace API.DTOs;

/// <summary>Spending per category. A line without its own category counts under its invoice's default category.</summary>
public class CategorySummaryDto
{
    public int? CategoryId { get; set; }
    public string? CategoryName { get; set; }
    public int Count { get; set; }

    /// <summary>Σ unit price × quantity of the lines (the same base as <c>Invoice.ItemsTotal</c>).</summary>
    public decimal Total { get; set; }
}
