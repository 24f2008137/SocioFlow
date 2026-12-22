using System.Buffers.Text;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

public class TokenService
{
    private readonly SymmetricSecurityKey _key;

    public TokenService(IConfiguration cfg)
    {
        var k = cfg["Jwt:Key"] ?? throw new InvalidOperationException("Jwt:Key is missing");
        _key = new SymmetricSecurityKey(Convert.FromBase64String(k));
    }

    public string CreateAccessToken(string userId, string? tenantId, string role, string stamp)
    {
        var claims = new List<Claim> { new("sub", userId), new("role", role), new("sstamp", stamp) };
        if (tenantId != null) claims.Add(new Claim("tenant_id", tenantId));

        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = "socioflow",
            Audience = "socioflow-web",
            Subject = new ClaimsIdentity(claims),
            Expires = DateTime.UtcNow.AddMinutes(15),
            SigningCredentials = new SigningCredentials(_key, SecurityAlgorithms.HmacSha256)
        });
    }

    // returns (value for the cookie, hash for the database)
    public static (string Token, string Hash) NewRefreshToken()
    {
        var raw = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
        return (raw, Hash(raw));
    }

    public static string Hash(string raw) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();
}