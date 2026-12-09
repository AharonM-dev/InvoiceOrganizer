using System.Text.Json.Serialization;

namespace API.Entities;

// Stored as strings (see AppDbContext) and serialized as strings in the API,
// so the database and the JSON stay readable and reordering the members is safe.

[JsonConverter(typeof(JsonStringEnumConverter<InvoiceStatus>))]
public enum InvoiceStatus
{
    PendingReview,
    Approved,
}

/// <summary>Israeli document types (G2 adds the rules that depend on them).</summary>
[JsonConverter(typeof(JsonStringEnumConverter<DocumentType>))]
public enum DocumentType
{
    /// <summary>חשבונית מס</summary>
    TaxInvoice,

    /// <summary>קבלה</summary>
    Receipt,

    /// <summary>חשבונית מס-קבלה</summary>
    TaxInvoiceReceipt,
}

[JsonConverter(typeof(JsonStringEnumConverter<DealerType>))]
public enum DealerType
{
    /// <summary>עוסק מורשה</summary>
    Licensed,

    /// <summary>עוסק פטור</summary>
    Exempt,

    /// <summary>חברה (בע״מ)</summary>
    Company,
}
