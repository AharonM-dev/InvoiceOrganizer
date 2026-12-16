using API.Data;
using API.DTOs;
using API.Entities;
using API.Services;
using API.Services.Demo;
using API.Extensions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;


namespace API.Controllers;

/// <summary>
/// Body of DELETE /api/account: the user retypes their email to confirm. A demo account has no email of its own to
/// retype, so it sends none (D-30, jj).
/// </summary>
public record DeleteAccountRequest(string? Email);

[ApiController]
[Route("api/[controller]")]
public class AccountController(
    AppDbContext context,
    ITokenService tokenService,
    AccountDeletion accountDeletion,
    DemoAccountService demoAccounts) : ControllerBase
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
            IsAdmin = false,
            CreatedAt = DateTime.UtcNow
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

    /// <summary>
    /// Creates a demo account with ready data and signs it in: the same response as login. A new account per
    /// call, deleted with all its data after 24 hours (G4-04). Rate limited per client IP (<see cref="DemoOptions"/>).
    /// </summary>
    [AllowAnonymous]
    [EnableRateLimiting(DemoOptions.RateLimitPolicy)]
    [HttpPost("demo")]
    [ProducesResponseType<UserDto>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<UserDto>> CreateDemo(CancellationToken ct)
    {
        var user = await demoAccounts.CreateAsync(ct);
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
            ReportingPeriod = user.ReportingPeriod,
            IsDemo = user.IsDemo,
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
        if (req.ReportingPeriod is { } reportingPeriod)
            user.ReportingPeriod = reportingPeriod;
        await context.SaveChangesAsync();

        return new ProfileDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            ReportingPeriod = user.ReportingPeriod,
            IsDemo = user.IsDemo,
        };
    }

    /// <summary>
    /// Permanently deletes the signed-in user and everything they own: invoice items, invoices,
    /// suppliers, categories, uploaded documents and the uploaded files on disk. A real account confirms
    /// with its email; a demo account ("סיים את ההדגמה") needs no confirmation in the body.
    /// </summary>
    [Authorize]
    [HttpDelete]
    public async Task<IActionResult> DeleteAccount(DeleteAccountRequest req)
    {
        var userId = User.GetUserId();

        var user = await context.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId);
        if (user is null) return NotFound();

        if (!user.IsDemo && NormalizeEmail(req.Email ?? string.Empty) != user.Email)
            return BadRequest("Email confirmation does not match");

        await accountDeletion.DeleteAsync(userId);
        return NoContent();
    }
}
