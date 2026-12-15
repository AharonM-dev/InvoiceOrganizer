using System.Text.Json;
using API.Constants;
using API.Data;
using API.DTOs.Ocr;
using API.DTOs.Periods;
using API.Entities;
using API.Extensions;
using API.Services.Invoices;
using API.Services.Periods;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace API.Controllers;

/// <summary>
/// Reporting periods (spec §5.2): each period's state, the export for the accountant, and marking it as sent.
/// Periods follow the user's <see cref="Users.ReportingPeriod"/> setting and are addressed by their first day,
/// e.g. <c>api/periods/2026-11-01</c>. Amounts follow <see cref="InvoiceAmounts"/> (approved only, document totals).
/// Warnings live only on documents still waiting for review, which already keep their period open; approving a
/// document accepts its warnings, so an approved invoice never holds a period open (R2.5, user decision).
/// </summary>
[Authorize]
[ApiController]
[Route("api/[controller]")]
public class PeriodsController(AppDbContext db, TimeProvider time) : ControllerBase
{
    // Waiting for the user: still extracting, ready for review, or failed (to retry or reject).
    private static readonly string[] PendingStatuses = [OcrStatuses.Pending, OcrStatuses.PendingValidation, OcrStatuses.Failed];

    private static readonly Func<Invoice, decimal> TotalOf = InvoiceAmounts.Total.Compile();
    private static readonly Func<Invoice, decimal> VatOf = InvoiceAmounts.Vat.Compile();
    private static readonly Func<Invoice, decimal> PreVatOf = InvoiceAmounts.PreVat.Compile();

    /// <summary>
    /// Every period from the earliest one with data to the current one, newest first. Dates before
    /// <see cref="PeriodCalendar.Earliest"/> and after the current period are ignored here (D-11), so a mistyped year
    /// can't make the list endless; such an invoice still counts in its own period when that period is asked for.
    /// An exported period stays listed even when its invoices were deleted.
    /// </summary>
    [HttpGet]
    public async Task<ActionResult<IEnumerable<PeriodDto>>> List()
    {
        var userId = User.GetUserId();
        var length = await ReportingPeriodOfAsync(userId);
        if (length is null)
            return NotFound();
        var data = await LoadAsync(userId, length.Value, span: null);

        var today = Today();
        var current = PeriodCalendar.For(today, data.Length);
        var first = data.Approved.Select(i => i.InvoiceDate)
            .Concat(data.Pending.Select(p => p.Date))
            .Concat(data.Records.Select(r => r.Start))
            .Where(d => d >= PeriodCalendar.Earliest)
            .Append(current.Start)
            .Min();

        var periods = new List<PeriodDto>();
        for (var span = current; span.End >= first; span = PeriodCalendar.Previous(span, data.Length))
            periods.Add(ToDto(span, today, data));
        return periods;
    }

    [HttpGet("{start}")]
    public async Task<ActionResult<PeriodDto>> Get(DateOnly start)
    {
        var (data, span, error) = await LoadPeriodAsync(start);
        if (error is not null)
            return error;
        return ToDto(span, Today(), data!);
    }

    /// <summary>
    /// The home screen's figures for the period (spec §4.1 areas 2–4): its total with pre-VAT and VAT, what is still
    /// pending with an estimate, the comparison with earlier periods and where the money went. Any period can be
    /// asked for, a future one too. See <see cref="PeriodSummaryCalculator"/>.
    /// </summary>
    [HttpGet("{start}/summary")]
    public async Task<ActionResult<PeriodSummaryDto>> Summary(DateOnly start)
    {
        var (data, span, error) = await LoadPeriodAsync(start, includeNames: true, allPeriods: true);
        if (error is not null)
            return error;

        var today = Today();
        var invoices = data!.Approved
            .Select(i => new SummaryInvoice(i.InvoiceDate, TotalOf(i), PreVatOf(i), VatOf(i),
                i.CategoryId, i.Category?.Name, i.SupplierId, i.Supplier.Name))
            .ToList();
        var summary = PeriodSummaryCalculator.Calculate(span, data.Length, today, invoices, data.Pending);

        return new PeriodSummaryDto
        {
            Period = ToDto(span, today, data),
            Total = summary.Total,
            PreVat = summary.PreVat,
            Vat = summary.Vat,
            Pending = summary.Pending,
            Comparison = summary.Comparison,
            Categories = summary.Categories,
            Suppliers = summary.Suppliers,
        };
    }

    /// <summary>
    /// Records the export and returns the rows of the file (the client builds the file). Allowed from any state
    /// except "no invoices"; from an open period the pending items are left out and counted (G4-01 a).
    /// Exporting again replaces the snapshot; after a sending, that sending is kept as a note.
    /// </summary>
    [HttpPost("{start}/export")]
    public async Task<ActionResult<PeriodExportDto>> Export(DateOnly start)
    {
        var (data, span, error) = await LoadPeriodAsync(start, includeNames: true);
        if (error is not null)
            return error;

        var today = Today();
        if (span.Start > today)
            return Problem(statusCode: StatusCodes.Status400BadRequest,
                title: "Period has not started", detail: "התקופה עוד לא התחילה.");

        var before = ToDto(span, today, data!);
        if (before.State == PeriodState.NoInvoices)
            return Problem(statusCode: StatusCodes.Status409Conflict,
                title: "Period has no invoices", detail: "אין חשבוניות בתקופה.");

        var record = data!.RecordFor(span);
        if (record is null)
        {
            record = new ReportingPeriod { UserId = User.GetUserId(), Start = span.Start, End = span.End };
            db.ReportingPeriods.Add(record);
            data.Records.Add(record);
        }
        if (record.SentAt is not null)
        {
            record.PreviousSentAt = record.SentAt;
            record.SentAt = null;
        }

        var invoices = data.ApprovedIn(span)
            .OrderBy(i => i.InvoiceDate).ThenBy(i => i.InvoiceNumber).ThenBy(i => i.Id)
            .ToList();
        record.ExportedAt = time.GetUtcNow().UtcDateTime;
        record.ExportedInvoices.Clear();
        foreach (var invoice in invoices)
            record.ExportedInvoices.Add(new ReportingPeriodExportedInvoice
            {
                InvoiceId = invoice.Id,
                Total = TotalOf(invoice),
                Vat = VatOf(invoice),
            });
        await db.SaveChangesAsync();

        return new PeriodExportDto
        {
            Period = ToDto(span, today, data),
            PendingLeftOut = before.PendingCount,
            Rows = invoices.Select(i => new PeriodExportRowDto
            {
                InvoiceId = i.Id,
                SupplierName = i.Supplier.Name,
                SupplierTaxId = i.Supplier.TaxId,
                InvoiceNumber = i.InvoiceNumber,
                InvoiceDate = i.InvoiceDate,
                DocumentType = i.DocumentType,
                PreVat = PreVatOf(i),
                Vat = VatOf(i),
                Total = TotalOf(i),
                AllocationNumber = i.AllocationNumber,
            }).ToList(),
        };
    }

    /// <summary>Marks an exported period as sent to the accountant (G4-07); the date is editable and defaults to today.</summary>
    [HttpPut("{start}/sent")]
    public async Task<ActionResult<PeriodDto>> MarkSent(DateOnly start, MarkPeriodSentRequest request)
    {
        var (data, span, error) = await LoadPeriodAsync(start);
        if (error is not null)
            return error;

        var record = data!.RecordFor(span);
        if (record?.ExportedAt is null)
            return Problem(statusCode: StatusCodes.Status409Conflict,
                title: "Period was not exported", detail: "אפשר לסמן כנשלח רק אחרי ייצוא.");

        var today = Today();
        var sentAt = request.SentAt ?? today;
        if (sentAt > today)
        {
            ModelState.AddModelError(nameof(request.SentAt), "תאריך השליחה לא יכול להיות בעתיד.");
            return ValidationProblem(ModelState);
        }

        record.SentAt = sentAt;
        await db.SaveChangesAsync();
        return ToDto(span, today, data);
    }

    /// <summary>Undoes "sent": the period goes back to awaiting sending.</summary>
    [HttpDelete("{start}/sent")]
    public async Task<ActionResult<PeriodDto>> UnmarkSent(DateOnly start)
    {
        var (data, span, error) = await LoadPeriodAsync(start);
        if (error is not null)
            return error;

        var record = data!.RecordFor(span);
        if (record?.SentAt is null)
            return Problem(statusCode: StatusCodes.Status409Conflict,
                title: "Period is not marked as sent", detail: "התקופה לא מסומנת כנשלחה.");

        record.SentAt = null;
        await db.SaveChangesAsync();
        return ToDto(span, Today(), data);
    }

    private Task<ReportingPeriodLength?> ReportingPeriodOfAsync(string userId) =>
        db.Users.Where(u => u.Id == userId).Select(u => (ReportingPeriodLength?)u.ReportingPeriod).FirstOrDefaultAsync();

    private DateOnly Today() => DateOnly.FromDateTime(time.GetLocalNow().DateTime);

    private PeriodDto ToDto(PeriodSpan span, DateOnly today, PeriodData data)
    {
        var invoices = data.ApprovedIn(span)
            .Select(i => new CountedInvoice(i.Id, TotalOf(i), VatOf(i), i.UpdatedAt))
            .ToList();
        var pending = data.Pending.Count(p => span.Contains(p.Date));
        var record = data.RecordFor(span);
        var evaluation = PeriodEvaluator.Evaluate(span, today, invoices, pending, record);

        return new PeriodDto
        {
            Start = span.Start,
            End = span.End,
            State = evaluation.State,
            InvoiceCount = invoices.Count,
            PendingCount = pending,
            ExportedAt = record?.ExportedAt is { } exportedAt ? DateTime.SpecifyKind(exportedAt, DateTimeKind.Utc) : null,
            SentAt = record?.SentAt,
            PreviousSentAt = record?.PreviousSentAt,
            Changed = evaluation.Changed,
            VatDifference = evaluation.Changes.Sum(c => c.VatDifference),
            Changes = evaluation.Changes,
        };
    }

    /// <summary>
    /// Loads one period's data (with <paramref name="allPeriods"/>, every period's), or the error to return:
    /// 400 when <paramref name="start"/> is not a period start.
    /// </summary>
    private async Task<(PeriodData? Data, PeriodSpan Span, ActionResult? Error)> LoadPeriodAsync(DateOnly start,
        bool includeNames = false, bool allPeriods = false)
    {
        var userId = User.GetUserId();
        var length = await ReportingPeriodOfAsync(userId);
        if (length is null)
            return (null, default, NotFound());

        if (!PeriodCalendar.IsStart(start, length.Value))
        {
            ModelState.AddModelError(nameof(start), "זה לא היום הראשון של תקופה.");
            return (null, default, ValidationProblem(ModelState));
        }

        var span = PeriodCalendar.For(start, length.Value);
        return (await LoadAsync(userId, length.Value, allPeriods ? null : span, includeNames), span, null);
    }

    /// <summary>
    /// The user's approved invoices, pending items and period records; all of them, or one period's invoices.
    /// <paramref name="includeNames"/> loads each invoice's supplier and category.
    /// </summary>
    private async Task<PeriodData> LoadAsync(string userId, ReportingPeriodLength length, PeriodSpan? span, bool includeNames = false)
    {
        var invoices = db.Invoices.AsNoTracking().Where(i => i.UserId == userId);
        if (span is { } s)
            invoices = invoices.Where(i => i.InvoiceDate >= s.Start && i.InvoiceDate <= s.End);
        if (includeNames)
            invoices = invoices.Include(i => i.Supplier).Include(i => i.Category);
        var loaded = await invoices.ToListAsync();

        var documents = await db.UploadedDocuments.AsNoTracking()
            .Where(d => d.UserId == userId && PendingStatuses.Contains(d.OcrStatus))
            .Select(d => new { d.UploadedAt, d.ExtractedJson })
            .ToListAsync();
        var pending = documents
            .Select(d => (Draft: ReadDraft(d.ExtractedJson), d.UploadedAt))
            .Select(d => new PendingItem(d.Draft?.InvoiceDate ?? LocalDate(d.UploadedAt), Estimate(d.Draft)))
            .Concat(loaded.Where(i => i.Status == InvoiceStatus.PendingReview).Select(i => new PendingItem(i.InvoiceDate, TotalOf(i))))
            .ToList();

        // Tracked: Export and the sent endpoints change them. Only records on the current grid apply.
        var months = PeriodCalendar.Months(length);
        var records = (await db.ReportingPeriods
                .Where(r => r.UserId == userId)
                .Include(r => r.ExportedInvoices)
                .ToListAsync())
            .Where(r => PeriodCalendar.IsStart(r.Start, length) && r.End == r.Start.AddMonths(months).AddDays(-1))
            .ToList();

        return new PeriodData(length, loaded.Where(i => i.Status == InvoiceStatus.Approved).ToList(), pending, records);
    }

    /// <summary>The extracted draft; null when extraction has not run or the JSON is unreadable.</summary>
    private static ExtractedData? ReadDraft(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return null;
        try
        {
            return JsonSerializer.Deserialize<ExtractedData>(json);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>
    /// A pending document's estimated amount including VAT: its extracted total, else pre-VAT + VAT when both were
    /// extracted; null (counted, not estimated) otherwise. Extracted lines are not summed: too unreliable for a figure.
    /// </summary>
    private static decimal? Estimate(ExtractedData? draft) =>
        draft?.Total ?? (draft?.Subtotal is { } subtotal && draft.VatAmount is { } vat ? subtotal + vat : null);

    /// <summary>Upload times are stored in UTC; the period is chosen by the server's local date.</summary>
    private DateOnly LocalDate(DateTime utc) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), time.LocalTimeZone));

    private sealed record PeriodData(ReportingPeriodLength Length, List<Invoice> Approved, List<PendingItem> Pending, List<ReportingPeriod> Records)
    {
        public IEnumerable<Invoice> ApprovedIn(PeriodSpan span) => Approved.Where(i => span.Contains(i.InvoiceDate));

        public ReportingPeriod? RecordFor(PeriodSpan span) => Records.FirstOrDefault(r => r.Start == span.Start && r.End == span.End);
    }
}
