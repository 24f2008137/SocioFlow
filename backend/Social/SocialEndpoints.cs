using System.Data;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Dapper;
using Microsoft.AspNetCore.WebUtilities;
using MySqlConnector;

public class SocialAccountRow
{
    public string AccountId { get; set; } = "";
    public string Platform { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string? Username { get; set; }
    public string? PictureUrl { get; set; }
    [JsonPropertyName("type")]
    public string AccountType { get; set; } = "Profile";
    public string? ParentAccountId { get; set; }
    public string Status { get; set; } = "";
    public DateTime? TokenExpiry { get; set; }
    public DateTime ConnectedAt { get; set; }
}

public class AccountTokenRow
{
    public string Platform { get; set; } = "";
    public string ExternalId { get; set; } = "";
    public byte[] EncryptedToken { get; set; } = [];
}

// per-account options ride along with each target; scheduled posts, drafts and
// retry replay them from request_json, so the worker applies them every time
public record PostTarget(string? AccountId, string? Platform, TargetOptions? Options = null);
public record TargetOptions(
    string? Type = null,                // feed | story | reel | video | short
    string? FirstComment = null,        // Instagram / Facebook
    List<string>? Collaborators = null, // Instagram, max 3
    bool? AiLabel = null,               // Instagram
    string? Title = null,               // YouTube
    string? Privacy = null);            // youtube: public | unlisted | private
public record CreatePostRequest(string? Content, List<string>? MediaUrls, List<PostTarget>? Platforms,
    List<string>? MediaIds = null, bool Story = false,
    DateTime? PublishAt = null, string? Title = null, string? Privacy = null, bool MadeForKids = false,
    // per-platform overrides keyed by platform ("instagram", "facebook", …) or account id; Content stays the fallback
    Dictionary<string, string>? Captions = null, bool Draft = false);
public record TargetResult(string? AccountId, string? Platform, bool Success, string? PostId, string? Error);

// All routes live here. Adding an app does not change this file.
public static class SocialEndpoints
{
    private const string StateCookie = "social_state";

    public static void MapSocialEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api").RequireAuthorization();
        g.MapGet("/connect/{platform}", Connect);
        g.MapGet("/connect/{platform}/callback", Callback);
        g.MapGet("/accounts", ListAccounts).RequireAuthorization("UserOrKey");
        g.MapDelete("/accounts/{id}", Disconnect);
        g.MapPost("/accounts/{id}/refresh", Refresh);
    }

    private static string? TenantId(ClaimsPrincipal u) => u.FindFirstValue("tenant_id");
    private static bool IsOwner(ClaimsPrincipal u) => u.FindFirstValue("role") == "Owner" && TenantId(u) != null;
    private static IResult Error(string code, int status) => Results.Json(new { error = code }, statusCode: status);
    private static string Trunc(string s, int max) => s.Length <= max ? s : s[..max];
    // what the account is on its own network: a YouTube channel, a Facebook page, an Instagram profile
    private static string AccountTypeFor(string platform) =>
        platform.Equals("YouTube", StringComparison.OrdinalIgnoreCase) ? "Channel" :
        platform.Equals("Facebook", StringComparison.OrdinalIgnoreCase) ? "Page" : "Profile";
    private static bool Same(string a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    private static CookieOptions StateOptions() => new()
    {
        HttpOnly = true, Secure = true, SameSite = SameSiteMode.Lax, Path = "/api/connect"
    };

    private static IResult Connect(string platform, ClaimsPrincipal user,
        IEnumerable<IConnectProvider> providers, HttpContext http)
    {
        if (!IsOwner(user)) return Error("FORBIDDEN", 403);
        var provider = providers.FirstOrDefault(p => Same(p.Platform, platform));
        if (provider is null) return Error("UNKNOWN_PLATFORM", 404);

        var state = provider.Platform + "." + WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        var options = StateOptions();
        options.Expires = DateTimeOffset.UtcNow.AddMinutes(10);
        http.Response.Cookies.Append(StateCookie, state, options);
        return Results.Redirect(provider.AuthorizeUrl(state));
    }

    private static async Task<IResult> Callback(string platform, string? code, string? state, string? error,
        ClaimsPrincipal user, IEnumerable<IConnectProvider> providers, MySqlConnection db,
        TokenProtector prot, HttpContext http)
    {
        if (!IsOwner(user)) return Error("FORBIDDEN", 403);
        var provider = providers.FirstOrDefault(p => Same(p.Platform, platform));
        if (provider is null) return Error("UNKNOWN_PLATFORM", 404);

        var expected = http.Request.Cookies[StateCookie];
        http.Response.Cookies.Delete(StateCookie, StateOptions());

        if (!string.IsNullOrEmpty(error)) return Error("CONNECT_DENIED", 400);
        if (string.IsNullOrEmpty(code) || string.IsNullOrEmpty(state) || string.IsNullOrEmpty(expected) ||
            !state.StartsWith(provider.Platform + ".") ||
            !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(state), Encoding.UTF8.GetBytes(expected)))
            return Error("BAD_STATE", 400);

        var found = await provider.DiscoverAsync(code);
        if (found is null) return Error("CONNECT_FAILED", 502);

        var tenantId = TenantId(user)!;
        var saved = new Dictionary<string, string>(); // externalId -> accountId

        // parents first, so children can point at them
        foreach (var a in found.OrderBy(a => a.ParentExternalId is null ? 0 : 1))
        {
            string? parentId = null;
            if (a.ParentExternalId is not null) saved.TryGetValue(a.ParentExternalId, out parentId);
            try
            {
                saved[a.ExternalId] = await db.QuerySingleAsync<string>("sp_social_save_account", new
                {
                    p_account_id = Guid.CreateVersion7().ToString(),
                    p_tenant_id = tenantId,
                    p_platform = a.Platform,
                    p_external_id = a.ExternalId,
                    p_display_name = Trunc(a.DisplayName, 200),
                    p_username = a.Username,
                    p_picture_url = a.PictureUrl,
                    p_parent_account_id = parentId,
                    p_account_type = AccountTypeFor(a.Platform),
                    p_encrypted_token = prot.Protect(a.Token, $"{tenantId}|{a.Platform}|{a.ExternalId}"),
                    p_key_version = prot.KeyVersion,
                    p_token_expiry = (DateTime?)null,
                    p_scopes = (string?)null,
                    p_user_id = user.FindFirstValue("sub")
                }, commandType: CommandType.StoredProcedure);
            }
            catch (MySqlException ex) when (ex.Message.Contains("ACCOUNT_LIMIT_REACHED"))
            {
                break; // out of room — save what connected so far and say so
            }
        }
        // popup=1 lets the window that opened this one close itself when it is done
        return Results.Redirect($"/accounts?connected={saved.Count}&popup=1");
    }

    private static async Task<IResult> ListAccounts(ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = TenantId(user);
        if (tenantId is null) return Error("FORBIDDEN", 403);
        return Results.Ok(await db.QueryAsync<SocialAccountRow>("sp_social_list_accounts",
            new { p_tenant_id = tenantId }, commandType: CommandType.StoredProcedure));
    }

    private static async Task<IResult> Disconnect(string id, ClaimsPrincipal user, MySqlConnection db)
    {
        if (!IsOwner(user)) return Error("FORBIDDEN", 403);
        var n = await db.ExecuteScalarAsync<int>("sp_social_disconnect_account",
            new { p_tenant_id = TenantId(user), p_account_id = id, p_user_id = user.FindFirstValue("sub") },
            commandType: CommandType.StoredProcedure);
        return n > 0 ? Results.NoContent() : Results.NotFound();
    }

    internal static Task<AccountTokenRow?> FindAccount(MySqlConnection db, string tenantId, string accountId) =>
        db.QuerySingleOrDefaultAsync<AccountTokenRow?>("sp_social_get_account",
            new { p_tenant_id = tenantId, p_account_id = accountId }, commandType: CommandType.StoredProcedure);

    internal static string Open(TokenProtector prot, string tenantId, AccountTokenRow row) =>
        prot.Unprotect(row.EncryptedToken, $"{tenantId}|{row.Platform}|{row.ExternalId}");

    private static async Task<IResult> Refresh(string id, ClaimsPrincipal user, MySqlConnection db,
        TokenProtector prot, IEnumerable<ISocialProvider> providers)
    {
        if (!IsOwner(user)) return Error("FORBIDDEN", 403);
        var tenantId = TenantId(user)!;
        var row = await FindAccount(db, tenantId, id);
        if (row is null) return Results.NotFound();
        var provider = providers.FirstOrDefault(p => Same(p.Platform, row.Platform));
        if (provider is null) return Error("UNKNOWN_PLATFORM", 400);

        var profile = await provider.GetProfileAsync(row.ExternalId, Open(prot, tenantId, row));
        if (profile is null) return Error("REFRESH_FAILED", 502);

        await db.ExecuteAsync("sp_social_update_profile", new
        {
            p_tenant_id = tenantId,
            p_platform = row.Platform,
            p_external_id = row.ExternalId,
            p_display_name = Trunc(profile.DisplayName, 200),
            p_username = profile.Username,
            p_picture_url = profile.PictureUrl
        }, commandType: CommandType.StoredProcedure);
        return Results.NoContent();
    }
}
