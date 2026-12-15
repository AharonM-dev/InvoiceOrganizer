using System.Linq.Expressions;
using System.Text.Json;
using API.Data;
using API.DTOs;
using API.DTOs.Ocr;
using API.Entities;
using API.Extensions;
using API.Services;
using API.Services.Invoices;
using API.Services.Periods;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.ComponentModel.DataAnnotations;


namespace API.Controllers;

// Invoices are created by the review flow (OcrController) or by manual entry here (POST), and edited here (PUT).
// Create and edit share InvoiceInputValidator and SupplierResolver with the review flow, so every path enforces the
// same rules and a first save never fails for lack of a supplier (Q-09).
// Summaries count approved invoices only and sum the document's total including VAT, never the lines
// (spec §5.1). The rule lives in InvoiceAmounts; the category breakdown uses the invoice's category.
// Date-range contract: every `from`/`to` (and `fromDate`/`toDate`) bound is inclusive.
// InvoiceDate is a DateOnly, so `to = today` includes every invoice dated today.
[Authorize]
[ApiController]
[Route("api/[controller]")]
public class InvoicesController(
    AppDbContext db,
    CategoryAuthorization categoryAuthorization,
    SupplierResolver supplierResolver) : ControllerBase
{
    private static readonly Expression<Func<Invoice, InvoiceListDto>> ToListDto = WithAmount(i => new InvoiceListDto
    {
        Id = i.Id,
        InvoiceNumber = i.InvoiceNumber,
        InvoiceDate = i.InvoiceDate,
        Status = i.Status,
        ItemsTotal = i.ItemsTotal,
        Total = i.Total,
        Currency = i.Currency,
        SupplierName = i.Supplier != null ? i.Supplier.Name : null,
        DueDate = i.DueDate,
        IsPaid = i.IsPaid,
        HasFile = i.FilePath != null
    }, dto => dto.Amount);

    private static readonly Expression<Func<Invoice, InvoiceSearchRowDto>> ToSearchRow = WithAmount(i => new InvoiceSearchRowDto
    {
        Id = i.Id,
        InvoiceNumber = i.InvoiceNumber,
        InvoiceDate = i.InvoiceDate,
        Status = i.Status,
        ItemsTotal = i.ItemsTotal,
        Total = i.Total,
        Currency = i.Currency,
        SupplierId = i.SupplierId,
        SupplierName = i.Supplier.Name,
        CategoryId = i.CategoryId,
        CategoryName = i.Category != null ? i.Category.Name : null,
        DueDate = i.DueDate,
        IsPaid = i.IsPaid,
        HasFile = i.FilePath != null
    }, dto => dto.Amount);

    private static readonly Expression<Func<Invoice, InvoiceDetailDto>> ToDetailDto = WithAmount(i => new InvoiceDetailDto
    {
        Id = i.Id,
        InvoiceNumber = i.InvoiceNumber,
        InvoiceDate = i.InvoiceDate,
        Status = i.Status,
        DocumentType = i.DocumentType,
        SupplierId = i.SupplierId,
        SupplierName = i.Supplier != null ? i.Supplier.Name : null,
        CategoryId = i.CategoryId,
        ItemsTotal = i.ItemsTotal,
        Subtotal = i.Subtotal,
        VatAmount = i.VatAmount,
        Total = i.Total,
        Currency = i.Currency,
        AllocationNumber = i.AllocationNumber,
        DueDate = i.DueDate,
        IsPaid = i.IsPaid,
        HasFile = i.FilePath != null,
        UploadedDocumentId = i.UploadedDocumentId,
        Items = i.Items.OrderBy(item => item.Id).Select(item => new InvoiceItemDetailDto
        {
            Id = item.Id,
            Name = item.Name,
            UnitPrice = item.Price,
            Quantity = item.Quantity,
            CategoryId = item.CategoryId
        }).ToList()
    }, dto => dto.Amount);

    /// <summary>
    /// Adds <c>amount = InvoiceAmounts.Total(invoice)</c> to a DTO projection. The rule is invoked, not
    /// written again, and EF inlines the invocation, so the amount is still computed in SQL.
    /// </summary>
    private static Expression<Func<Invoice, TDto>> WithAmount<TDto>(
        Expression<Func<Invoice, TDto>> projection, Expression<Func<TDto, decimal>> amountProperty)
    {
        var init = (MemberInitExpression)projection.Body;
        var property = ((MemberExpression)amountProperty.Body).Member;
        var amount = Expression.Bind(property, Expression.Invoke(InvoiceAmounts.Total, projection.Parameters[0]));
        return Expression.Lambda<Func<Invoice, TDto>>(
            Expression.MemberInit(init.NewExpression, init.Bindings.Append(amount)), projection.Parameters);
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<InvoiceListDto>>> Get(
        [FromQuery] int? supplierId,
        [FromQuery] DateOnly? fromDate,
        [FromQuery] DateOnly? toDate
    )
    {
        var userId = User.GetUserId();
        var q = db.Invoices.AsNoTracking()
            .Where(i => i.UserId == userId);

        if (supplierId.HasValue)
            q = q.Where(i => i.SupplierId == supplierId.Value);

        if (fromDate.HasValue)
            q = q.Where(i => i.InvoiceDate >= fromDate.Value);

        if (toDate.HasValue)
            q = q.Where(i => i.InvoiceDate <= toDate.Value);

        var data = await q
            .OrderByDescending(i => i.InvoiceDate)
            .ThenByDescending(i => i.Id)
            .Select(ToListDto)
            .ToListAsync();
        return Ok(data);
    }

    /// <summary>
    /// Searches every period (spec §4.2): text or amount, period, supplier, category, dates. Returns 20 rows per
    /// request and one summary over all the matching rows, on the same basis as home.
    /// </summary>
    /// <remarks>
    /// Paging is by offset: the screen only ever adds the next 20 ("עוד 20") and starts again from 0 when a filter
    /// changes, and a user's own archive changes only by their own edits, after which the list is read again.
    /// A supplier or category id that isn't the user's simply matches nothing.
    /// </remarks>
    [HttpGet("search")]
    [ProducesResponseType<InvoiceSearchResultDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<InvoiceSearchResultDto>> Search([FromQuery] InvoiceSearchQuery query)
    {
        var userId = User.GetUserId();

        if (query.From > query.To)
        {
            ModelState.AddModelError(nameof(query.To), "תאריך הסיום מוקדם מתאריך ההתחלה.");
            return ValidationProblem(ModelState);
        }

        PeriodSpan? period = null;
        if (query.Period is { } start)
        {
            var length = await db.Users.Where(u => u.Id == userId)
                .Select(u => (ReportingPeriodLength?)u.ReportingPeriod).FirstOrDefaultAsync();
            if (length is null)
                return NotFound();
            if (!PeriodCalendar.IsStart(start, length.Value))
            {
                ModelState.AddModelError(nameof(query.Period), "זה לא היום הראשון של תקופה.");
                return ValidationProblem(ModelState);
            }
            period = PeriodCalendar.For(start, length.Value);
        }

        var matching = db.Invoices.AsNoTracking().Where(i => i.UserId == userId).Matching(query, period);

        // One row more than a page tells whether there is a next one.
        var rows = await matching
            .OrderByDescending(i => i.InvoiceDate)
            .ThenByDescending(i => i.Id)
            .Skip(query.Offset)
            .Take(InvoiceSearch.PageSize + 1)
            .Select(ToSearchRow)
            .ToListAsync();
        var hasMore = rows.Count > InvoiceSearch.PageSize;

        var byStatus = await matching.GroupBy(i => i.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToListAsync();
        var rowCount = byStatus.Sum(s => s.Count);
        var counted = byStatus.Where(s => s.Status == InvoiceStatus.Approved).Sum(s => s.Count);
        var total = await matching.WhereCounted().Select(InvoiceAmounts.Total).SumAsync();
        var vat = await matching.WhereCounted().Select(InvoiceAmounts.Vat).SumAsync();

        return Ok(new InvoiceSearchResultDto
        {
            Items = rows.Take(InvoiceSearch.PageSize).ToList(),
            RowCount = rowCount,
            NextOffset = hasMore ? query.Offset + InvoiceSearch.PageSize : null,
            Summary = new InvoiceSearchSummaryDto
            {
                Count = counted,
                Total = total,
                PreVat = total - vat,
                Vat = vat,
                NotCounted = rowCount - counted,
            },
        });
    }

    [HttpGet("exists")]
    public async Task<ActionResult<bool>> HasAnyInvoices()
    {
        var userId = User.GetUserId();

        var exists = await db.Invoices
            .AsNoTracking()
            .AnyAsync(i => i.UserId == userId);

        return Ok(exists);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<InvoiceDetailDto>> GetOne(int id)
    {
        var userId = User.GetUserId();
        var invoice = await FindDetailAsync(id, userId);
        if (invoice is null)
            return NotFound();

        invoice.FieldSources = await FieldSourcesOfAsync(invoice, userId);
        return Ok(invoice);
    }

    /// <summary>
    /// Compares the invoice with its document's extraction (<see cref="FieldSources"/>). Null with no document,
    /// or when the stored extraction is missing or can't be parsed: the invoice is still returned.
    /// </summary>
    private async Task<FieldSourcesDto?> FieldSourcesOfAsync(InvoiceDetailDto invoice, string userId)
    {
        if (invoice.UploadedDocumentId is not { } documentId)
            return null;

        var json = await db.UploadedDocuments.AsNoTracking()
            .Where(d => d.Id == documentId && d.UserId == userId)
            .Select(d => d.ExtractedJson)
            .FirstOrDefaultAsync();
        if (string.IsNullOrWhiteSpace(json))
            return null;

        ExtractedData? extracted;
        try
        {
            extracted = JsonSerializer.Deserialize<ExtractedData>(json);
        }
        catch (JsonException)
        {
            return null;
        }
        if (extracted is null)
            return null;

        var supplierTaxId = await db.Suppliers.AsNoTracking()
            .Where(s => s.Id == invoice.SupplierId && s.UserId == userId)
            .Select(s => s.TaxId)
            .FirstOrDefaultAsync();
        return FieldSources.Compare(invoice, supplierTaxId, extracted);
    }

    /// <summary>
    /// Manual entry: an invoice without a file. Saved as approved, like a reviewed upload. With no <c>supplierId</c>,
    /// the supplier is matched by tax id, then by name, or created with the invoice.
    /// </summary>
    [HttpPost]
    [ProducesResponseType<InvoiceDetailDto>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<InvoiceDetailDto>> Create(SaveInvoiceRequest request)
    {
        var userId = User.GetUserId();
        var input = request.ToInput();

        var (supplier, problem) = await ValidateAsync(userId, request, input);
        if (problem is not null)
            return problem;

        var invoice = new Invoice
        {
            UserId = userId,
            // The navigation, not the id: a supplier created on this save has no id yet.
            Supplier = supplier!,
            Status = InvoiceStatus.Approved,
        };
        input.ApplyTo(invoice);

        // One SaveChanges inserts a new supplier together with the invoice.
        db.Invoices.Add(invoice);
        await db.SaveChangesAsync();

        return CreatedAtAction(nameof(GetOne), new { id = invoice.Id }, await FindSavedAsync(invoice.Id, userId));
    }

    /// <summary>Edits an invoice: header fields, supplier and lines (the lines are replaced).
    /// Status, owner and the original file do not change.</summary>
    [HttpPut("{id:int}")]
    [ProducesResponseType<InvoiceDetailDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<InvoiceDetailDto>> Update(int id, SaveInvoiceRequest request)
    {
        var userId = User.GetUserId();
        var invoice = await db.Invoices
            .Include(i => i.Items)
            .FirstOrDefaultAsync(i => i.Id == id && i.UserId == userId);
        if (invoice is null)
            return NotFound();

        var input = request.ToInput();
        var (supplier, problem) = await ValidateAsync(userId, request, input);
        if (problem is not null)
            return problem;

        invoice.Supplier = supplier!;
        input.ApplyTo(invoice);
        await db.SaveChangesAsync();

        return Ok(await FindSavedAsync(id, userId));
    }

    private Task<InvoiceDetailDto?> FindDetailAsync(int id, string userId) =>
        db.Invoices.AsNoTracking()
            .Where(i => i.Id == id && i.UserId == userId)
            .Select(ToDetailDto)
            .FirstOrDefaultAsync();

    /// <summary>The invoice just saved, as <see cref="GetOne"/> returns it (with its field sources).</summary>
    private async Task<InvoiceDetailDto> FindSavedAsync(int id, string userId)
    {
        var saved = (await FindDetailAsync(id, userId))!;
        saved.FieldSources = await FieldSourcesOfAsync(saved, userId);
        return saved;
    }

    /// <summary>
    /// The shared input rules, the supplier (chosen, matched or created, as the review flow does) and ownership of
    /// every category. Field errors come back together, in one 400; a supplier error carries its <c>code</c>.
    /// </summary>
    private async Task<(Supplier? Supplier, ActionResult? Problem)> ValidateAsync(
        string userId, SaveInvoiceRequest request, InvoiceInput input)
    {
        var errors = InvoiceInputValidator.Validate(input);

        // A created supplier is only added to the context: nothing is written unless the save goes ahead.
        var resolution = await supplierResolver.ResolveOrCreateAsync(
            userId, request.SupplierId, request.SupplierTaxId, request.SupplierName);
        if (resolution.Supplier is not { } supplier)
            return (null, this.SupplierProblem(errors, resolution.ErrorCode!));

        if (errors.ErrorCount == 0)
        {
            var forbidden = await categoryAuthorization.GetForbiddenCategoryIdsAsync(userId, input.CategoryIds());
            if (forbidden.Count > 0)
                errors.AddModelError(nameof(InvoiceInput.Items), $"קטגוריות לא זמינות: {string.Join(", ", forbidden)}");
        }

        if (errors.ErrorCount > 0)
            return (null, ValidationProblem(errors));

        // The first category saved with a supplier becomes its default (spec §5.3).
        SupplierResolver.RememberFirstCategory(supplier, input.CategoryId);
        return (supplier, null);
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var userId = User.GetUserId();
        var invoice = await db.Invoices.FirstOrDefaultAsync(i => i.Id == id && i.UserId == userId);
        if (invoice is null)
            return NotFound();

        db.Invoices.Remove(invoice);
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpGet("summary/by-month")]
    public async Task<ActionResult<IEnumerable<MonthSummaryDto>>> SummaryByYear(
        [FromQuery, Range(1, 9999)] int? year,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] int? supplierId
    )
    {
        var userId = User.GetUserId();
        var today = DateOnly.FromDateTime(DateTime.Today);

        // `first` and `last` are both inclusive.
        DateOnly first, last;
        if (year.HasValue)
        {
            first = new DateOnly(year.Value, 1, 1);
            last = new DateOnly(year.Value, 12, 31);
        }
        else if (from.HasValue || to.HasValue)
        {
            first = from ?? new DateOnly(today.Year, 1, 1);
            last = to ?? today;
        }
        else
        {
            first = new DateOnly(today.Year, 1, 1);
            last = new DateOnly(today.Year, 12, 31);
        }

        var q = CountedInvoices(userId)
            .Where(i => i.InvoiceDate >= first && i.InvoiceDate <= last);
        if (supplierId.HasValue)
            q = q.Where(i => i.SupplierId == supplierId.Value);
        var data = await q
            .GroupBy(i => new { i.InvoiceDate.Year, i.InvoiceDate.Month }, InvoiceAmounts.Total)
            .Select(g => new MonthSummaryDto
            {
                Year = g.Key.Year,
                Month = g.Key.Month,
                Count = g.Count(),
                Total = g.Sum()
            })
            .OrderBy(ms => ms.Year).ThenBy(ms => ms.Month)
            .ToListAsync();
        return Ok(data);
    }

    [HttpGet("summary/by-day")]
    public async Task<ActionResult<IEnumerable<DaySummaryDto>>> SummaryByDay(
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] int? supplierId
    )
    {
        var userId = User.GetUserId();
        var q = CountedInvoices(userId);
        if (supplierId.HasValue)
            q = q.Where(i => i.SupplierId == supplierId.Value);
        if (from.HasValue)
            q = q.Where(i => i.InvoiceDate >= from.Value);
        if (to.HasValue)
            q = q.Where(i => i.InvoiceDate <= to.Value);

        var data = await q
            .GroupBy(i => i.InvoiceDate, InvoiceAmounts.Total)
            .Select(g => new DaySummaryDto
            {
                Date = g.Key,
                Count = g.Count(),
                Total = g.Sum()
            })
            .OrderBy(d => d.Date)
            .ToListAsync();
        return Ok(data);
    }

    [HttpGet("summary/by-week")]
    public async Task<ActionResult<IEnumerable<WeekSummaryDto>>> SummaryByWeek(
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] int? supplierId
    )
    {
        var userId = User.GetUserId();
        var q = CountedInvoices(userId);
        if (supplierId.HasValue)
            q = q.Where(i => i.SupplierId == supplierId.Value);
        if (from.HasValue)
            q = q.Where(i => i.InvoiceDate >= from.Value);
        if (to.HasValue)
            q = q.Where(i => i.InvoiceDate <= to.Value);

        // Summed per day in SQL, then per week in memory, so the week-start expression needs no SQL translation.
        var days = await q
            .GroupBy(i => i.InvoiceDate, InvoiceAmounts.Total)
            .Select(g => new { Date = g.Key, Count = g.Count(), Total = g.Sum() })
            .ToListAsync();

        // Weeks start on Sunday.
        var data = days
            .GroupBy(d => d.Date.AddDays(-(int)d.Date.DayOfWeek))
            .Select(g => new WeekSummaryDto
            {
                WeekStart = g.Key,
                Count = g.Sum(d => d.Count),
                Total = g.Sum(d => d.Total)
            })
            .OrderBy(w => w.WeekStart)
            .ToList();
        return Ok(data);
    }

    [HttpGet("summary/by-supplier")]
    public async Task<ActionResult<IEnumerable<SupplierSummaryDto>>> SummaryBySupplier(
        [FromQuery, Range(1, 9999)] int year,
        [FromQuery, Range(1, 12)] int month
    )
    {
        var userId = User.GetUserId();
        var start = new DateOnly(year, month, 1);
        var end = start.AddMonths(1);

        var q = CountedInvoices(userId)
            .Where(i => i.InvoiceDate >= start && i.InvoiceDate < end);
        var data = await q
            .GroupBy(i => new { i.SupplierId, SupplierName = i.Supplier != null ? i.Supplier.Name : null },
                InvoiceAmounts.Total)
            .Select(g => new SupplierSummaryDto
            {
                SupplierId = g.Key.SupplierId,
                SupplierName = g.Key.SupplierName,
                Count = g.Count(),
                Total = g.Sum()
            })
            .ToListAsync();
        data = data
            .OrderByDescending(ss => ss.Total)
            .ToList();
        return Ok(data);
    }

    [HttpGet("summary/by-category")]
    public async Task<ActionResult<IEnumerable<CategorySummaryDto>>> SummaryByCategory(
        [FromQuery] int? year,
        [FromQuery] int? month,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        [FromQuery] int? supplierId
        )
    {
        var userId = User.GetUserId();

        // `first` and `last` are both inclusive.
        DateOnly? first = null, last = null;
        if (year.HasValue && month.HasValue)
        {
            first = new DateOnly(year.Value, month.Value, 1);
            last = first.Value.AddMonths(1).AddDays(-1);
        }
        else if (year.HasValue)
        {
            first = new DateOnly(year.Value, 1, 1);
            last = new DateOnly(year.Value, 12, 31);
        }
        else
        {
            first = from;
            last = to;
        }

        var q = CountedInvoices(userId);

        if (supplierId.HasValue)
            q = q.Where(i => i.SupplierId == supplierId.Value);

        if (first.HasValue)
            q = q.Where(i => i.InvoiceDate >= first.Value);
        if (last.HasValue)
            q = q.Where(i => i.InvoiceDate <= last.Value);

        // By the invoice's own category (spec §5.3); line categories are not split out.
        // Uncategorised invoices form one group with a null category.
        var data = await q
            .GroupBy(i => new { i.CategoryId, CategoryName = i.Category != null ? i.Category.Name : null },
                InvoiceAmounts.Total)
            .Select(g => new CategorySummaryDto
            {
                CategoryId = g.Key.CategoryId,
                CategoryName = g.Key.CategoryName,
                Count = g.Count(),
                Total = g.Sum()
            })
            .ToListAsync();
        data = data
            .OrderByDescending(x => x.Total)
            .ToList();

        return Ok(data);
    }

    [HttpGet("summary/by-year")]
    public async Task<ActionResult<IEnumerable<YearSummaryDto>>> SummaryByYearRange(
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to
        )
    {
        var userId = User.GetUserId();
        var today = DateOnly.FromDateTime(DateTime.Today);

        // Default window: the current year and the four before it. Both bounds are inclusive.
        var first = from ?? new DateOnly(today.Year - 4, 1, 1);
        var last = to ?? first.AddYears(5).AddDays(-1);

        var q = CountedInvoices(userId)
            .Where(i => i.InvoiceDate >= first && i.InvoiceDate <= last);
        var data = await q
            .GroupBy(i => i.InvoiceDate.Year, InvoiceAmounts.Total)
            .Select(g => new YearSummaryDto
            {
                Year = g.Key,
                Count = g.Count(),
                Total = g.Sum()
            })
            .OrderBy(x => x.Year)
            .ToListAsync();
        return Ok(data);
    }

    /// <summary>The user's invoices that count in summed figures (approved only), read-only.</summary>
    private IQueryable<Invoice> CountedInvoices(string userId) =>
        db.Invoices.AsNoTracking().Where(i => i.UserId == userId).WhereCounted();
}
