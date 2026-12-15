
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using API.Entities;
using API.Services.Demo;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;


namespace API.Services;
public interface ITokenService
{
    string CreateToken(Users user);
}

public class TokenService(IConfiguration config, IOptions<DemoOptions> demo) : ITokenService
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromDays(7);

    public string CreateToken(Users user)
    {
        var tokenKey = config["TokenKey"] ?? throw new Exception("TokenKey not found in configuration");
        if (tokenKey.Length < 64)
            throw new Exception("TokenKey must be at least 64 characters long");

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(tokenKey));

        var claims = new List<Claim>
            {
                new Claim(ClaimTypes.Email, user.Email),
                new Claim(ClaimTypes.NameIdentifier, user.Id)
            };

        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha512Signature);

        var tokenDescriptor = new SecurityTokenDescriptor
        {
            Subject = new ClaimsIdentity(claims),
            Expires = ExpiresAt(user),
            SigningCredentials = creds
        };
        
        var tokenHandler = new JwtSecurityTokenHandler();
        var token = tokenHandler.CreateToken(tokenDescriptor);
        return tokenHandler.WriteToken(token);
    }

    /// <summary>Seven days; a demo account's token expires with the account (G4-04), never later.</summary>
    private DateTime ExpiresAt(Users user)
    {
        var expires = DateTime.UtcNow.Add(Lifetime);
        if (user.IsDemo && user.CreatedAt is { } createdAt)
        {
            var accountEnd = DateTime.SpecifyKind(createdAt, DateTimeKind.Utc).Add(demo.Value.Lifetime);
            if (accountEnd < expires)
                expires = accountEnd;
        }
        return expires;
    }
}
    

