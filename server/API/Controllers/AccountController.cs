using API.Data;
using API.DTOs;
using API.Entities;
using API.Services;
using API.Extensions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;


namespace API.Controllers;

/// <summary>Body of DELETE /api/account: the user retypes their email to confirm.</summary>
public record DeleteAccountRequest(string Email);

[ApiController]
[Route("api/[controller]")]
public class AccountController(
    AppDbContext context,
    ITokenService tokenService,
    IWebHostEnvironment env,
    ILogger<AccountController> logger) : ControllerBase
{
    // Stateless and thread-safe; kept here so Program.cs needs no extra registration.
    private static readonly PasswordHasher<Users> PasswordHasher = new();

    [HttpPost("register")]
    public async Task<ActionResult<UserDto>> Register(RegisterDTO registerDTO)
    {
        var email = NormalizeEmail(registerDTO.Email);
        if (await context.Users.AnyAsync(x => x.Email == email))
            return BadRequest("Email is already in use");

        var user = new Users
        {
            Username = registerDTO.Username.Trim(),
            Email = email,
            IsAdmin = false
        };
        user.PasswordHash = PasswordHasher.HashPassword(user, registerDTO.Password);

        context.Users.Add(user);
        // Same SaveChanges as the user, so an account never exists without its starter categories.
        context.Categories.AddRange(DefaultCategories.For(user));
        try
        {
            await context.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            // Lost a race against a concurrent registration; the unique index on Email caught it.
            return BadRequest("Email is already in use");
        }
        return user.ToDto(tokenService);
    }

    [HttpPost("login")]
    public async Task<ActionResult<UserDto>> Login(LoginDto loginDto)
    {
        var email = NormalizeEmail(loginDto.Email);
        var user = await context.Users.SingleOrDefaultAsync(x => x.Email == email);
        if (user == null) return Unauthorized("Invalid credentials");

        var result = PasswordHasher.VerifyHashedPassword(user, user.PasswordHash, loginDto.Password);
        if (result == PasswordVerificationResult.Failed)
            return Unauthorized("Invalid credentials");

        if (result == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = PasswordHasher.HashPassword(user, loginDto.Password);
            await context.SaveChangesAsync();
        }

        return user.ToDto(tokenService);
    }

    private static string NormalizeEmail(string email) => email.Trim().ToLowerInvariant();

    [Authorize]
    [HttpGet("profile")]
    public async Task<ActionResult<ProfileDto>> GetProfile()
    {
        var userId = User.GetUserId();

        var user = await context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == userId);

        if (user is null) return NotFound();

        return new ProfileDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            Budget = user.MonthlyBudget
        };
    }

    [Authorize]
    [HttpPut("profile")]
    public async Task<ActionResult<ProfileDto>> UpdateProfile(UpdateProfileRequest req)
    {
        var userId = User.GetUserId();

        var user = await context.Users.FirstOrDefaultAsync(u => u.Id == userId);
        if (user is null) return NotFound();

        var newUsername = (req.Username ?? string.Empty).Trim();
        if (newUsername.Length == 0)
            return BadRequest(new { message = "Username is required" });

        user.Username = newUsername;
        user.MonthlyBudget = req.Budget;
        await context.SaveChangesAsync();

        return new ProfileDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            Budget = user.MonthlyBudget
        };
    }

    /// <summary>
    /// Permanently deletes the signed-in user and everything they own: invoice items, invoices,
    /// suppliers, categories, uploaded documents and the uploaded files on disk.
    /// </summary>
    [Authorize]
    [HttpDelete]
    public async Task<IActionResult> DeleteAccount(DeleteAccountRequest req)
    {
        var userId = User.GetUserId();

        var user = await context.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId);
        if (user is null) return NotFound();

        if (NormalizeEmail(req.Email ?? string.Empty) != user.Email)
            return BadRequest("Email confirmation does not match");

        // Read the file paths before the rows that point to them are gone.
        var filePaths = await context.UploadedDocuments
            .Where(d => d.UserId == userId)
            .Select(d => d.FilePath)
            .ToListAsync();
        filePaths.AddRange(await context.Invoices
            .Where(i => i.UserId == userId && i.FilePath != null)
            .Select(i => i.FilePath!)
            .ToListAsync());

        // Explicit deletes in FK order instead of relying on cascade configuration.
        await using (var tx = await context.Database.BeginTransactionAsync())
        {
            await context.InvoiceItems.Where(i => i.Invoice.UserId == userId).ExecuteDeleteAsync();
            await context.Invoices.Where(i => i.UserId == userId).ExecuteDeleteAsync();
            await context.Suppliers.Where(s => s.UserId == userId).ExecuteDeleteAsync();
            await context.Categories.Where(c => c.UserId == userId).ExecuteDeleteAsync();
            await context.UploadedDocuments.Where(d => d.UserId == userId).ExecuteDeleteAsync();
            await context.Users.Where(u => u.Id == userId).ExecuteDeleteAsync();
            await tx.CommitAsync();
        }

        // Files go only after the DB commit: a failed transaction must not leave rows without files.
        DeleteUploadedFiles(filePaths);

        return NoContent();
    }

    private void DeleteUploadedFiles(IEnumerable<string> relativePaths)
    {
        var webRoot = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
        var uploadsRoot = Path.GetFullPath(Path.Combine(webRoot, "uploads")) + Path.DirectorySeparatorChar;
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

        foreach (var relativePath in relativePaths.Where(p => !string.IsNullOrWhiteSpace(p)).Distinct())
        {
            // Resolve and confine to the uploads folder, so a bad DB value can never delete anything else.
            var fullPath = Path.GetFullPath(Path.Combine(webRoot, relativePath));
            if (!fullPath.StartsWith(uploadsRoot, comparison))
            {
                logger.LogWarning("Skipped deleting a file outside the uploads folder: {Path}", relativePath);
                continue;
            }

            try
            {
                if (System.IO.File.Exists(fullPath))
                    System.IO.File.Delete(fullPath);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // The account is already gone; an orphaned file is logged rather than failing the request.
                logger.LogWarning(ex, "Could not delete uploaded file {Path}", relativePath);
            }
        }
    }
}

