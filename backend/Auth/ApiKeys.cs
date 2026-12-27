using System.Buffers.Text;
using System.Data;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using Dapper;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;
using MySqlConnector;

public record CreateKeyRequest(string? Name);

public class ApiKeyRow
{
    public string KeyId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Prefix { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime? LastUsedAt { get; set; }
}

public class ApiKeyIdentityRow
{
    public string TenantId { get; set; } = "";
    public string KeyId { get; set; } = "";
}

// Reads "Authorization: Bearer sk_..."
public class ApiKeyHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger,
    UrlEncoder encoder, MySqlConnection db)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "ApiKey";

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var header = Request.Headers.Authorization.ToString();
        if (!header.StartsWith("Bearer sk_")) return AuthenticateResult.NoResult();

        var key = header["Bearer ".Length..].Trim();
        if (key.Length > 100) return AuthenticateResult.Fail("Invalid API key.");

        var row = await db.QuerySingleOrDefaultAsync<ApiKeyIdentityRow?>("sp_apikey_authenticate",
            new { p_hash = TokenService.Hash(key) }, commandType: CommandType.StoredProcedure);
        if (row is null) return AuthenticateResult.Fail("Invalid API key.");

        var identity = new ClaimsIdentity(
            [new Claim("tenant_id", row.TenantId), new Claim("role", "ApiKey"), new Claim("key_id", row.KeyId)],
            SchemeName, "key_id", "role");
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
    }
}

public static class ApiKeyEndpoints
{
    public static void MapApiKeyEndpoints(this WebApplication app)
    {
        // default login only, so a key can never manage keys
        var g = app.MapGroup("/api/keys").RequireAuthorization();
        g.MapPost("/", Create);
        g.MapGet("/", List);
        g.MapDelete("/{id}", Revoke);
    }

    private static string? OwnerTenant(ClaimsPrincipal u) =>
        u.FindFirstValue("role") == "Owner" ? u.FindFirstValue("tenant_id") : null;

    private static async Task<IResult> Create(CreateKeyRequest req, ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = OwnerTenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var name = req.Name?.Trim() ?? "";
        if (name.Length is 0 or > 100) return Results.BadRequest(new { error = "NAME_REQUIRED" });

        var key = "sk_" + Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
        var id = Guid.CreateVersion7().ToString();
        var added = await db.ExecuteScalarAsync<int>("sp_apikey_create", new
        {
            p_key_id = id,
            p_tenant_id = tenantId,
            p_user_id = user.FindFirstValue("sub"),
            p_name = name,
            p_prefix = key[..10],
            p_hash = TokenService.Hash(key)
        }, commandType: CommandType.StoredProcedure);

        if (added == 0) return Results.Conflict(new { error = "KEY_LIMIT_REACHED" });
        // the only time the full key is ever returned
        return Results.Json(new { keyId = id, name, key }, statusCode: 201);
    }

    private static async Task<IResult> List(ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = OwnerTenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        return Results.Ok(await db.QueryAsync<ApiKeyRow>("sp_apikey_list",
            new { p_tenant_id = tenantId }, commandType: CommandType.StoredProcedure));
    }

    private static async Task<IResult> Revoke(string id, ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = OwnerTenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var n = await db.ExecuteScalarAsync<int>("sp_apikey_revoke",
            new { p_tenant_id = tenantId, p_key_id = id }, commandType: CommandType.StoredProcedure);
        return n > 0 ? Results.NoContent() : Results.NotFound();
    }
}
