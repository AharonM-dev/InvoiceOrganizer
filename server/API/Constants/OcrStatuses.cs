namespace API.Constants;

/// <summary>
/// Lifecycle of an uploaded document:
/// Pending → PendingValidation → Saved, or Pending → Failed (→ Pending again on retry).
/// A document awaiting review or a failed one can be Rejected by its owner.
/// </summary>
public static class OcrStatuses
{
    public const string Pending = "Pending";
    public const string PendingValidation = "PendingValidation";
    public const string Saved = "Saved";
    public const string Failed = "Failed";
    public const string Rejected = "Rejected";

    public static readonly IReadOnlyList<string> All =
        [Pending, PendingValidation, Saved, Failed, Rejected];
}
