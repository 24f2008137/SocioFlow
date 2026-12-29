using System.Data;
using System.Net.Mail;
using System.Security.Claims;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Authentication;
using MySqlConnector;

public record RegisterRequest(
    string? BusinessName, string? FullName, string? Email, string? Password, string? TimeZone);

public record LoginRequest(string? Email, string? Password, string? TwoFactorCode);

public class UserRow
{
    public string UserId { get; set; } = "";
    public string? TenantId { get; set; }
    public string Role { get; set; } = "";
    public string? PasswordHash { get; set; }
    public string? GoogleSub { get; set; }
    public string Status { get; set; } = "";
    public bool TwoFactorEnabled { get; set; }
    public DateTime? LockoutEnd { get; set; }
    public string Stamp { get; set; } = "";
    public string? TenantStatus { get; set; }
}

public class RefreshRow
{
    public string Result { get; set; } = "";
    public string? UserId { get; set; }
    public string? TenantId { get; set; }
    public string? Role { get; set; }
    public string? Stamp { get; set; }
}

public static class AuthEndpoints
{
    private static readonly string DummyHash = PasswordHasher.Hash("dummy-password-for-timing");

    public static void MapAuthEndpoints(this WebApplication app)
    {
        var auth = app.MapGroup("/api/auth");

        auth.MapPost("/register", Register);
        auth.MapPost("/login", Login);
        auth.MapPost("/refresh", Refresh);
        auth.MapPost("/logout", Logout);
        auth.MapGet("/google", () => Results.Challenge(
            new AuthenticationProperties { RedirectUri = "/api/auth/google/callback" },
            ["Google"]));
        auth.MapGet("/google/callback", GoogleCallback);
        auth.MapGet("/me", async (ClaimsPrincipal u, MySqlConnection db) =>
        {
            var userId = u.FindFirstValue("sub");
            string? name = null, email = null;
            if (userId is not null)
            {
                var row = await db.QueryFirstOrDefaultAsync(
                    "SELECT full_name, email FROM users WHERE user_id = @userId", new { userId });
                if (row is not null) { name = (string?)row.full_name; email = (string?)row.email; }
            }
            return Results.Ok(new
            {
                userId,
                role = u.FindFirstValue("role"),
                tenantId = u.FindFirstValue("tenant_id"),
                name,
                email
            });
        }).RequireAuthorization();
    }

    private static async Task<IResult> Register(RegisterRequest req, MySqlConnection db,
        EmailSender mail, IConfiguration cfg)
    {
        var business = req.BusinessName?.Trim() ?? "";
        var fullName = req.FullName?.Trim() ?? "";
        var email = req.Email?.Trim() ?? "";
        var password = req.Password ?? "";
        var timeZone = string.IsNullOrWhiteSpace(req.TimeZone) ? "UTC" : req.TimeZone.Trim();

        var errors = new Dictionary<string, string[]>();
        if (business.Length is < 2 or > 150) errors["businessName"] = ["Must be 2 to 150 characters."];
        if (fullName.Length is < 2 or > 150) errors["fullName"] = ["Must be 2 to 150 characters."];
        if (email.Length > 254 || !MailAddress.TryCreate(email, out var parsed) || parsed.Address != email)
            errors["email"] = ["Invalid email."];
        if (password.Length is < 10 or > 128) errors["password"] = ["Must be 10 to 128 characters."];
        if (!TimeZoneInfo.TryFindSystemTimeZoneById(timeZone, out _))
            errors["timeZone"] = ["Unknown time zone."];

        if (errors.Count > 0) return Results.ValidationProblem(errors);

        var userId = NewId();
        var tenantId = NewId();

        try
        {
            await ExecAsync(db, "sp_auth_register_owner", new
            {
                p_tenant_id = tenantId,
                p_name = business,
                p_slug = MakeSlug(business),
                p_time_zone = timeZone,
                p_contact_email = email,
                p_user_id = userId,
                p_email = email,
                p_password_hash = PasswordHasher.Hash(password),
                p_full_name = fullName,
                p_stamp = Guid.NewGuid().ToString()
            });
        }
        catch (MySqlException ex) when (ex.ErrorCode == MySqlErrorCode.DuplicateKeyEntry)
        {
            return Results.Conflict(new { error = "EMAIL_IN_USE" });
        }

        await AuthSecurityEndpoints.SendEmailTokenAsync(db, userId, email, "EmailVerification",
            "Verify your Publishr email", "Welcome to Publishr! Click below to verify your email address.",
            cfg["App:PublicUrl"] ?? "https://localhost:4200", "/verify-email?token=", mail, 24);

        return Results.Json(new { message = "Registered. Check your inbox for a verification email." }, statusCode: 201);
    }

    private static async Task<IResult> Login(LoginRequest req, MySqlConnection db, TokenService tokens, HttpContext http)
    {
        var email = req.Email?.Trim() ?? "";
        var password = req.Password ?? "";
        if (email.Length is 0 or > 254 || password.Length is 0 or > 128)
            return Error("INVALID_CREDENTIALS", 401);

        var user = await FindUserAsync(db, "sp_auth_get_user_for_login", new { p_email = email });

        if (user?.LockoutEnd > DateTime.UtcNow)
            return Error("ACCOUNT_LOCKED", 429);

        // Always verify, so unknown emails take about as long as known ones
        var passwordOk = PasswordHasher.Verify(password, user?.PasswordHash ?? DummyHash);
        if (user?.PasswordHash is null || !passwordOk)
        {
            if (user != null)
                await ExecAsync(db, "sp_auth_record_failed_login", new { p_user_id = user.UserId });
            return Error("INVALID_CREDENTIALS", 401);
        }

        if (user.Status == "PendingVerification") return Error("EMAIL_NOT_VERIFIED", 403);
        if (user.Status != "Active") return Error("ACCOUNT_DISABLED", 403);
        if (IsSuspended(user)) return Error("BUSINESS_SUSPENDED", 403);

        if (user.TwoFactorEnabled)
        {
            var pending = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim("sub", user.UserId), new Claim("kind", "2fa")], "External"));
            await http.SignInAsync("External", pending, new AuthenticationProperties
            {
                ExpiresUtc = DateTimeOffset.UtcNow.AddMinutes(5),
                IsPersistent = false
            });
            return Results.Ok(new { twoFactorRequired = true });
        }

        await ExecAsync(db, "sp_auth_clear_login_failures", new { p_user_id = user.UserId });
        await IssueSessionAsync(db, tokens, http, user.UserId, user.TenantId, user.Role, user.Stamp);

        return Results.Ok(new { userId = user.UserId, role = user.Role, tenantId = user.TenantId });
    }

    private static async Task<IResult> GoogleCallback(HttpContext http, MySqlConnection db, TokenService tokens)
    {
        var result = await http.AuthenticateAsync("External");
        await http.SignOutAsync("External"); // temporary cookie is single-use
        if (!result.Succeeded || result.Principal is null)
            return Error("GOOGLE_LOGIN_FAILED", 401);

        var p = result.Principal;
        var sub = p.FindFirstValue(ClaimTypes.NameIdentifier);
        var email = p.FindFirstValue(ClaimTypes.Email)?.Trim();
        var name = p.FindFirstValue(ClaimTypes.Name)?.Trim();
        var verified = string.Equals(p.FindFirstValue("email_verified"), "true", StringComparison.OrdinalIgnoreCase);

        if (string.IsNullOrEmpty(sub) || string.IsNullOrEmpty(email) || !verified)
            return Error("GOOGLE_EMAIL_NOT_VERIFIED", 403);

        var user = await FindUserAsync(db, "sp_auth_get_user_by_google_sub", new { p_google_sub = sub })
                   ?? await FindUserAsync(db, "sp_auth_get_user_by_email", new { p_email = email });

        if (user is null)
        {
            var displayName = string.IsNullOrWhiteSpace(name) ? email.Split('@')[0] : name;
            if (displayName.Length > 100) displayName = displayName[..100];

            var userId = NewId();
            var tenantId = NewId();
            var stamp = Guid.NewGuid().ToString();

            try
            {
                await ExecAsync(db, "sp_auth_register_google_owner", new
                {
                    p_tenant_id = tenantId,
                    p_tenant_name = $"{displayName}'s business",
                    p_slug = MakeSlug(displayName),
                    p_contact_email = email,
                    p_user_id = userId,
                    p_email = email,
                    p_google_sub = sub,
                    p_full_name = displayName,
                    p_stamp = stamp
                });
            }
            catch (MySqlException ex) when (ex.ErrorCode == MySqlErrorCode.DuplicateKeyEntry)
            {
                return Error("GOOGLE_SIGNUP_CONFLICT", 409);
            }

            await IssueSessionAsync(db, tokens, http, userId, tenantId, "Owner", stamp);
        }
        else
        {
            if (user.Role == "PlatformAdmin") return Error("ADMIN_MUST_USE_PASSWORD", 403);
            if (user.GoogleSub != null && user.GoogleSub != sub) return Error("GOOGLE_ACCOUNT_MISMATCH", 403);
            if (user.Status is not ("Active" or "PendingVerification")) return Error("ACCOUNT_DISABLED", 403);
            if (IsSuspended(user)) return Error("BUSINESS_SUSPENDED", 403);

            await ExecAsync(db, "sp_auth_link_google_account", new { p_user_id = user.UserId, p_google_sub = sub });

            if (user.TwoFactorEnabled)
            {
                var pending = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim("sub", user.UserId), new Claim("kind", "2fa")], "External"));
                await http.SignInAsync("External", pending, new AuthenticationProperties
                {
                    ExpiresUtc = DateTimeOffset.UtcNow.AddMinutes(5),
                    IsPersistent = false
                });
                return Results.Redirect("/login?twofa=1");
            }

            await IssueSessionAsync(db, tokens, http, user.UserId, user.TenantId, user.Role, user.Stamp);
        }

        return Results.Redirect("/");
    }

    // ---------- Helpers ----------
    private static async Task<IResult> Refresh(MySqlConnection db, TokenService tokens, HttpContext http)
    {
        var raw = http.Request.Cookies["refresh_token"];
        if (string.IsNullOrEmpty(raw) || raw.Length > 200)
            return Error("NO_REFRESH_TOKEN", 401);

        var (newRaw, newHash) = TokenService.NewRefreshToken();
        var row = await db.QuerySingleOrDefaultAsync<RefreshRow>(
            "sp_auth_rotate_refresh_token",
            new
            {
                p_old_hash = TokenService.Hash(raw),
                p_new_token_id = NewId(),
                p_new_hash = newHash,
                p_ip = http.Connection.RemoteIpAddress?.ToString()
            },
            commandType: CommandType.StoredProcedure);

        if (row is null || row.Result != "OK")
        {
            ClearAuthCookies(http.Response);
            return Error("SESSION_INVALID", 401);
        }

        SetAuthCookies(http.Response,
            tokens.CreateAccessToken(row.UserId!, row.TenantId, row.Role!, row.Stamp!), newRaw);
        return Results.Ok(new { userId = row.UserId, role = row.Role, tenantId = row.TenantId });
    }

    private static async Task<IResult> Logout(MySqlConnection db, HttpContext http)
    {
        var raw = http.Request.Cookies["refresh_token"];
        if (!string.IsNullOrEmpty(raw) && raw.Length <= 200)
            await ExecAsync(db, "sp_auth_revoke_refresh_family", new { p_hash = TokenService.Hash(raw) });

        ClearAuthCookies(http.Response);
        return Results.NoContent();
    }

    private static void SetAuthCookies(HttpResponse res, string access, string refresh)
    {
        res.Cookies.Append("access_token", access, AuthCookie("/", SameSiteMode.Lax, TimeSpan.FromMinutes(15)));
        res.Cookies.Append("refresh_token", refresh, AuthCookie("/api/auth", SameSiteMode.Strict, TimeSpan.FromDays(30)));
    }

    private static void ClearAuthCookies(HttpResponse res)
    {
        res.Cookies.Delete("access_token", new CookieOptions { Path = "/", Secure = true, SameSite = SameSiteMode.Lax });
        res.Cookies.Delete("refresh_token", new CookieOptions { Path = "/api/auth", Secure = true, SameSite = SameSiteMode.Strict });
    }

    private static Task<int> ExecAsync(MySqlConnection db, string procedure, object args) =>
        db.ExecuteAsync(procedure, args, commandType: CommandType.StoredProcedure);

    private static Task<UserRow?> FindUserAsync(MySqlConnection db, string procedure, object args) =>
        db.QuerySingleOrDefaultAsync<UserRow?>(procedure, args, commandType: CommandType.StoredProcedure);

    internal static async Task IssueSessionAsync(MySqlConnection db, TokenService tokens, HttpContext http,
        string userId, string? tenantId, string role, string stamp)
    {
        await http.SignOutAsync("External");
        var access = tokens.CreateAccessToken(userId, tenantId, role, stamp);
        var (refresh, refreshHash) = TokenService.NewRefreshToken();

        await ExecAsync(db, "sp_auth_insert_refresh_token", new
        {
            p_token_id = NewId(),
            p_user_id = userId,
            p_token_hash = refreshHash,
            p_family_id = NewId(),
            p_created_ip = http.Connection.RemoteIpAddress?.ToString()
        });

        SetAuthCookies(http.Response, access, refresh);
    }

    private static CookieOptions AuthCookie(string path, SameSiteMode sameSite, TimeSpan lifetime) => new()
    {
        HttpOnly = true,
        Secure = true,
        SameSite = sameSite,
        Path = path,
        Expires = DateTimeOffset.UtcNow.Add(lifetime)
    };

    private static IResult Error(string code, int status) =>
        Results.Json(new { error = code }, statusCode: status);

    private static bool IsSuspended(UserRow user) =>
        user.TenantStatus != null && user.TenantStatus != "Active";

    private static string NewId() => Guid.CreateVersion7().ToString();

    private static string MakeSlug(string name)
    {
        var slug = Regex.Replace(name.ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
        if (slug.Length > 60) slug = slug[..60].Trim('-');
        if (slug.Length == 0) slug = "biz";
        return $"{slug}-{Guid.NewGuid().ToString("N")[..6]}";
    }
}