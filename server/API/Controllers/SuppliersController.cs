using System.Linq.Expressions;
using API.Data;
using API.DTOs;
using API.Entities;
using API.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace API.Controllers;

[Authorize]
[ApiController]
[Route("api/[controller]")]
public class SuppliersController(AppDbContext db) : ControllerBase
{
    private static readonly Expression<Func<Supplier, SupplierDto>> ToDtoExpr = s => new SupplierDto
    {
        Id = s.Id,
        Name = s.Name,
        SupNum = s.SupNum,
        ContactEmail = s.ContactEmail,
        PhoneNumber = s.PhoneNumber,
        Address = s.Address
    };

    private static readonly Func<Supplier, SupplierDto> ToDto = ToDtoExpr.Compile();

    [HttpGet]
    public async Task<ActionResult<IEnumerable<SupplierDto>>> Get()
    {
        var userId = User.GetUserId();
        return await db.Suppliers.AsNoTracking()
            .Where(s => s.UserId == userId)
            .OrderBy(s => s.Name)
            .Select(ToDtoExpr)
            .ToListAsync();
    }

    // Kept because Create points to it via CreatedAtAction.
    [HttpGet("{id:int}")]
    public async Task<ActionResult<SupplierDto>> GetOne(int id)
    {
        var userId = User.GetUserId();
        var s = await db.Suppliers.AsNoTracking()
            .Where(x => x.Id == id && x.UserId == userId)
            .Select(ToDtoExpr)
            .FirstOrDefaultAsync();
        return s is null ? NotFound() : s;
    }

    [HttpPost]
    [ProducesResponseType<SupplierDto>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<SupplierDto>> Create(CreateSupplierRequest req)
    {
        var userId = User.GetUserId();

        // One supplier per tax id per user (no unique index: wave 1.5 has no migrations).
        // The 409 carries the existing supplier so the review screen can select it instead.
        if (req.SupNum > 0)
        {
            var existing = await db.Suppliers.AsNoTracking()
                .Where(s => s.UserId == userId && s.SupNum == req.SupNum)
                .Select(ToDtoExpr)
                .FirstOrDefaultAsync();
            if (existing != null)
            {
                var problem = ProblemDetailsFactory.CreateProblemDetails(
                    HttpContext,
                    statusCode: StatusCodes.Status409Conflict,
                    title: "Supplier already exists",
                    detail: $"ספק עם ח.פ זה כבר קיים ברשימה: {existing.Name}.");
                problem.Extensions["existingSupplier"] = existing;
                return new ObjectResult(problem) { StatusCode = StatusCodes.Status409Conflict };
            }
        }

        var supplier = new Supplier
        {
            Name = req.Name,
            SupNum = req.SupNum,
            ContactEmail = req.ContactEmail,
            PhoneNumber = req.PhoneNumber,
            Address = req.Address,
            UserId = userId
        };

        db.Suppliers.Add(supplier);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(GetOne), new { id = supplier.Id }, ToDto(supplier));
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var userId = User.GetUserId();
        var s = await db.Suppliers.FirstOrDefaultAsync(x => x.Id == id && x.UserId == userId);
        if (s is null) return NotFound();

        var supplierInUse = await db.Invoices
            .AnyAsync(x => x.SupplierId == id && x.UserId == userId);

        if (supplierInUse) return Conflict("Cannot delete supplier because it is used by existing invoices.");

        db.Suppliers.Remove(s);
        await db.SaveChangesAsync();

        return NoContent();
    }
}
