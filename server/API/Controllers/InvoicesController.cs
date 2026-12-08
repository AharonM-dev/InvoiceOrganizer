using API.Data;
using API.DTOs;
using API.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.ComponentModel.DataAnnotations;


namespace API.Controllers;

// Invoices are created only through the OCR review flow (OcrController).
// Date-range contract: every `from`/`to` (and `fromDate`/`toDate`) bound is inclusive.
// InvoiceDate is a DateOnly, so `to = today` includes every invoice dated today.
[Authorize]
[ApiController]
[Route("api/[controller]")]
public class InvoicesController(AppDbContext db) : ControllerBase
{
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
            .Select(i => new InvoiceListDto
            {
                Id = i.Id,
                InvoiceNumber = i.InvoiceNumber,
                InvoiceDate = i.InvoiceDate,
                Total = i.Total,
                SupplierName = i.Supplier != null ? i.Supplier.Name : null,
                HasFile = i.FilePath != null
            })
            .ToListAsync();
        return Ok(data);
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
        var invoice = await db.Invoices
            .AsNoTracking()
            .Where(i => i.Id == id && i.UserId == userId)
            .Select(i => new InvoiceDetailDto
            {
                Id = i.Id,
                InvoiceNumber = i.InvoiceNumber,
                InvoiceDate = i.InvoiceDate,
                Total = i.Total,
                SupplierId = i.SupplierId,
                SupplierName = i.Supplier != null ? i.Supplier.Name : null,
                HasFile = i.FilePath != null,
                Items = i.Items.Select(item => new InvoiceItemDetailDto
                {
                    Id = item.Id,
                    Name = item.Name,
                    Price = item.Price,
                    Quantity = item.Quantity,
                    CategoryId = item.CategoryId
                }).ToList()
            })
            .FirstOrDefaultAsync();

        return invoice is null ? NotFound() : Ok(invoice);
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

        var q = db.Invoices.AsNoTracking()
            .Where(i => i.UserId == userId && i.InvoiceDate >= first && i.InvoiceDate <= last);
        if (supplierId.HasValue)
            q = q.Where(i => i.SupplierId == supplierId.Value);
        var data = await q
            .GroupBy(i => new { i.InvoiceDate.Year, i.InvoiceDate.Month })
            .Select(g => new MonthSummaryDto
            {
                Year = g.Key.Year,
                Month = g.Key.Month,
                Count = g.Count(),
                Total = g.Sum(i => i.Total)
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
        var q = db.Invoices.AsNoTracking().Where(i => i.UserId == userId);
        if (supplierId.HasValue)
            q = q.Where(i => i.SupplierId == supplierId.Value);
        if (from.HasValue)
            q = q.Where(i => i.InvoiceDate >= from.Value);
        if (to.HasValue)
            q = q.Where(i => i.InvoiceDate <= to.Value);

        var data = await q
            .GroupBy(i => i.InvoiceDate)
            .Select(g => new DaySummaryDto
            {
                Date = g.Key,
                Count = g.Count(),
                Total = g.Sum(i => i.Total)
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
        var q = db.Invoices.AsNoTracking().Where(i => i.UserId == userId);
        if (supplierId.HasValue)
            q = q.Where(i => i.SupplierId == supplierId.Value);
        if (from.HasValue)
            q = q.Where(i => i.InvoiceDate >= from.Value);
        if (to.HasValue)
            q = q.Where(i => i.InvoiceDate <= to.Value);

        var rows = await q
            .Select(i => new { i.InvoiceDate, i.Total })
            .ToListAsync();

        // Weeks start on Sunday. Grouped in memory so the week-start expression needs no SQL translation.
        var data = rows
            .GroupBy(r => r.InvoiceDate.AddDays(-(int)r.InvoiceDate.DayOfWeek))
            .Select(g => new WeekSummaryDto
            {
                WeekStart = g.Key,
                Count = g.Count(),
                Total = g.Sum(r => r.Total)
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

        var q = db.Invoices.AsNoTracking()
            .Where(i => i.InvoiceDate >= start && i.InvoiceDate < end && i.UserId == userId);
        var data = await q
            .GroupBy(i => new { i.SupplierId, SupplierName = i.Supplier != null ? i.Supplier.Name : null })
            .Select(g => new SupplierSummaryDto
            {
                SupplierId = g.Key.SupplierId,
                SupplierName = g.Key.SupplierName,
                Count = g.Count(),
                Total = g.Sum(i => i.Total)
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

        var q = db.InvoiceItems.AsNoTracking()
            .Where(ii => ii.Invoice.UserId == userId);

        if (supplierId.HasValue)
            q = q.Where(ii => ii.Invoice.SupplierId == supplierId.Value);

        if (first.HasValue)
            q = q.Where(ii => ii.Invoice.InvoiceDate >= first.Value);
        if (last.HasValue)
            q = q.Where(ii => ii.Invoice.InvoiceDate <= last.Value);

        var data = await q
            .GroupBy(ii => new { ii.CategoryId, CategoryName = ii.Category.Name })
            .Select(g => new CategorySummaryDto
            {
                CategoryId = g.Key.CategoryId,
                CategoryName = g.Key.CategoryName,
                Count = g.Count(),
                Total = g.Sum(x => x.Price * x.Quantity)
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

        var q = db.Invoices.AsNoTracking()
            .Where(i => i.UserId == userId && i.InvoiceDate >= first && i.InvoiceDate <= last);
        var data = await q
            .GroupBy(i => i.InvoiceDate.Year)
            .Select(g => new YearSummaryDto
            {
                Year = g.Key,
                Count = g.Count(),
                Total = g.Sum(x => x.Total)
            })
            .OrderBy(x => x.Year)
            .ToListAsync();
        return Ok(data);
    }
}
