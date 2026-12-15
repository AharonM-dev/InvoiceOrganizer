namespace API.Services.Invoices;

/// <summary>
/// The allocation-number schedule (spec §5.2a), from the <c>AllocationNumber</c> configuration section: from each
/// <see cref="AllocationThreshold.From"/> date, an invoice whose pre-VAT amount is above
/// <see cref="AllocationThreshold.PreVatAbove"/> needs an allocation number for its VAT to be deductible.
/// Kept in settings, not in code, because the law moves the threshold by date.
/// </summary>
public class AllocationNumberOptions
{
    public const string SectionName = "AllocationNumber";

    /// <summary>The rows in any order. Before the earliest one there is no check.</summary>
    public List<AllocationThreshold> Thresholds { get; set; } = [];

    /// <summary>The rows by date, earliest first.</summary>
    public IReadOnlyList<AllocationThreshold> Schedule() => Thresholds.OrderBy(t => t.From).ToList();

    /// <summary>The threshold in force on <paramref name="date"/>: the latest row from on or before it; null before the first.</summary>
    public decimal? ThresholdOn(DateOnly date) =>
        Thresholds.Where(t => t.From <= date)
            .OrderByDescending(t => t.From)
            .Select(t => (decimal?)t.PreVatAbove)
            .FirstOrDefault();
}

/// <summary>One row of the schedule: from <see cref="From"/>, a pre-VAT amount above <see cref="PreVatAbove"/> needs a number.</summary>
public class AllocationThreshold
{
    public DateOnly From { get; set; }
    public decimal PreVatAbove { get; set; }
}
