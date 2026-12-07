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

[ApiController]
[Route("api/[controller]")]
public class AccountController(AppDbContext context, ITokenService tokenService) : ControllerBase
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
}

