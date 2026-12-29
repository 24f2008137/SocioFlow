using System.Data;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authentication;
using MySqlConnector;
using OtpNet;

public record TokenBody(string? Token);
public record EmailBody(string? Email);
public record ResetPasswordBody(string? Token, string? Password);
public record ChangePasswordBody(string? CurrentPassword, string? NewPassword, string? TwoFactorCode);
public record TwoFactorLoginBody(string? Code, bool IsRecovery);
public record TwoFactorCodeBody(string? Code);

public class TwoFactorUserRow
{
    public string UserId { get; set; } = "";
    public string Email { get; set; } = "";
    public string? PasswordHash { get; set; }
    public string Role { get; set; } = "";
    public string? TenantId { get; set; }
    public string Status { get; set; } = "";
    public bool TwoFactorEnabled { get; set; }
    public byte[]? SecretEnc { get; set; }
    public string? RecoveryJson { get; set; }
    public string Stamp { get; set; } = "";
}

public static class AuthSecurityEndpoints
{
    public static void MapAuthSecurityEndpoints(this WebApplication app)
    {
        var auth = app.MapGroup("/api/auth");

        auth.MapPost("/verify-email", VerifyEmail);
        auth.MapPost("/resend-verification", ResendVerification);
        auth.MapPost("/forgot-password", ForgotPassword);
        auth.MapPost("/reset-password", ResetPassword);
        auth.MapPost("/login/2fa", LoginTwoFactor);
        auth.MapPost("/change-password", ChangePassword).RequireAuthorization();

        var tfa = auth.MapGroup("/2fa").RequireAuthorization();
        tfa.MapGet("/status", TfaStatus);
        tfa.MapPost("/setup", TfaSetup);
        tfa.MapPost("/enable", TfaEnable);
        tfa.MapPost("/disable", TfaDisable);
    }

    private static async Task<IResult> VerifyEmail(TokenBody body, MySqlConnection db)
    {
        if (string.IsNullOrWhiteSpace(body.Token) || body.Token.Length > 200)
            return Err("INVALID_OR_EXPIRED_TOKEN", 400);

        var userId = await db.ExecuteScalarAsync<string?>("sp_auth_consume_email_token",
            new { p_hash = Hash(body.Token.Trim()) }, commandType: CommandType.StoredProcedure);
        if (userId is null) return Err("INVALID_OR_EXPIRED_TOKEN", 400);
        return Results.Ok(new { message = "Email verified." });
    }

    private static async Task<IResult> ResendVerification(EmailBody body, MySqlConnection db,
        EmailSender mail, IConfiguration cfg)
    {
        var email = body.Email?.Trim() ?? "";
        if (email.Length is > 0 and <= 254)
        {
            var user = await FindByEmail(db, email);
            if (user?.Status == "PendingVerification")
            {
                await SendEmailTokenAsync(db, user.UserId, email, "EmailVerification",
                    "Verify your Publishr email",
                    "Click to verify your email address.",
                    cfg["App:PublicUrl"] ?? "https://localhost:4200", "/verify-email?token=", mail, 24);
            }
        }
        return Results.Ok(new { message = "If verification is needed, a link has been sent to that email." });
    }

    private static async Task<IResult> ForgotPassword(EmailBody body, MySqlConnection db,
        EmailSender mail, IConfiguration cfg)
    {
        var email = body.Email?.Trim() ?? "";
        if (email.Length is > 0 and <= 254)
        {
            var user = await FindByEmail(db, email);
            if (user is not null && user.Status is "Active" or "PendingVerification")
            {
                await SendEmailTokenAsync(db, user.UserId, email, "PasswordReset",
                    "Reset your Publishr password",
                    "Click to set a new password. This link expires in 1 hour and works once.",
                    cfg["App:PublicUrl"] ?? "https://localhost:4200", "/login?reset=", mail, 1);
            }
        }
        return Results.Ok(new { message = "If that email exists, a reset link has been sent to its inbox." });
    }

    private static async Task<IResult> ResetPassword(ResetPasswordBody body, MySqlConnection db)
    {
        if (string.IsNullOrWhiteSpace(body.Token) || body.Token.Length > 200)
            return Err("INVALID_OR_EXPIRED_TOKEN", 400);
        if (body.Password is null || body.Password.Length is < 10 or > 128)
            return Err("PASSWORD_LENGTH", 400);

        var userId = await db.ExecuteScalarAsync<string?>("sp_auth_reset_password",
            new { p_hash = Hash(body.Token.Trim()), p_password_hash = PasswordHasher.Hash(body.Password) },
            commandType: CommandType.StoredProcedure);
        if (userId is null) return Err("INVALID_OR_EXPIRED_TOKEN", 400);
        return Results.Ok(new { message = "Password updated." });
    }

    private static async Task<IResult> ChangePassword(ChangePasswordBody body, ClaimsPrincipal principal,
        MySqlConnection db, TokenProtector protector, TokenService tokens, HttpContext http)
    {
        var userId = principal.FindFirstValue("sub");
        if (userId is null) return Results.StatusCode(401);

        if (body.NewPassword is null || body.NewPassword.Length is < 10 or > 128)
            return Err("PASSWORD_LENGTH", 400);
        if (string.IsNullOrEmpty(body.CurrentPassword))
            return Err("WRONG_PASSWORD", 400);
        if (body.CurrentPassword == body.NewPassword)
            return Err("SAME_PASSWORD", 400);

        var user = await GetTwoFactorUser(db, userId);
        if (user is null || user.Status != "Active") return Results.StatusCode(401);
        if (user.PasswordHash is null) return Err("NO_PASSWORD_SET", 400);

        if (!PasswordHasher.Verify(body.CurrentPassword, user.PasswordHash))
        {
            await db.ExecuteAsync("sp_auth_record_failed_login", new { p_user_id = user.UserId },
                commandType: CommandType.StoredProcedure);
            return Err("WRONG_PASSWORD", 400);
        }

        if (user.TwoFactorEnabled)
        {
            var ok = CheckTotp(user, body.TwoFactorCode, protector)
                     || await ConsumeRecovery(db, user.UserId, body.TwoFactorCode);
            if (!ok) return Err("BAD_CODE", 400);
        }

        var newStamp = await db.ExecuteScalarAsync<string?>("sp_auth_change_password", new
        {
            p_user_id = user.UserId,
            p_password_hash = PasswordHasher.Hash(body.NewPassword)
        }, commandType: CommandType.StoredProcedure);

        if (string.IsNullOrEmpty(newStamp)) return Err("PASSWORD_CHANGE_FAILED", 500);

        await AuthEndpoints.IssueSessionAsync(db, tokens, http, user.UserId, user.TenantId, user.Role, newStamp);
        return Results.Ok(new { message = "Password changed. All other devices were signed out." });
    }

    private static async Task<IResult> LoginTwoFactor(TwoFactorLoginBody body, MySqlConnection db,
        TokenProtector protector, TokenService tokens, HttpContext http)
    {
        var pending = await http.AuthenticateAsync("External");
        if (!pending.Succeeded || pending.Principal?.FindFirstValue("kind") != "2fa")
            return Err("TWO_FACTOR_SESSION_EXPIRED", 401);
        var userId = pending.Principal.FindFirstValue("sub");
        if (userId is null) return Err("TWO_FACTOR_SESSION_EXPIRED", 401);

        var user = await GetTwoFactorUser(db, userId);
        if (user is null || !user.TwoFactorEnabled || user.Status != "Active")
            return Err("ACCOUNT_DISABLED", 403);

        var login = await db.QuerySingleOrDefaultAsync<UserRow?>("sp_auth_get_user_for_login",
            new { p_email = user.Email }, commandType: CommandType.StoredProcedure);
        if (login?.LockoutEnd > DateTime.UtcNow) return Err("ACCOUNT_LOCKED", 429);

        var ok = body.IsRecovery
            ? await ConsumeRecovery(db, user.UserId, body.Code)
            : CheckTotp(user, body.Code, protector);

        if (!ok)
        {
            await db.ExecuteAsync("sp_auth_record_failed_login", new { p_user_id = user.UserId },
                commandType: CommandType.StoredProcedure);
            return Err("BAD_CODE", 401);
        }

        await http.SignOutAsync("External");
        await db.ExecuteAsync("sp_auth_clear_login_failures", new { p_user_id = user.UserId },
            commandType: CommandType.StoredProcedure);
        await AuthEndpoints.IssueSessionAsync(db, tokens, http, user.UserId, user.TenantId, user.Role, user.Stamp);
        return Results.Ok(new { userId = user.UserId, role = user.Role, tenantId = user.TenantId });
    }

    private static async Task<IResult> TfaStatus(ClaimsPrincipal principal, MySqlConnection db)
    {
        var user = await CurrentTfaUser(principal, db);
        if (user is null) return Results.StatusCode(401);
        return Results.Ok(new { enabled = user.TwoFactorEnabled, pendingSetup = !user.TwoFactorEnabled && user.SecretEnc is not null });
    }

    private static async Task<IResult> TfaSetup(ClaimsPrincipal principal, MySqlConnection db, TokenProtector protector)
    {
        var user = await CurrentTfaUser(principal, db);
        if (user is null) return Results.StatusCode(401);
        if (user.TwoFactorEnabled) return Err("ALREADY_ENABLED", 400);

        var secret = Base32Encoding.ToString(KeyGeneration.GenerateRandomKey(20)).TrimEnd('=');
        var enc = protector.Protect(secret, user.UserId);
        var n = await db.ExecuteScalarAsync<int>("sp_2fa_save_secret",
            new { p_user_id = user.UserId, p_secret = enc }, commandType: CommandType.StoredProcedure);
        if (n == 0) return Err("ALREADY_ENABLED", 400);

        var label = Uri.EscapeDataString($"Publishr:{user.Email}");
        return Results.Ok(new
        {
            secret,
            otpauth = $"otpauth://totp/{label}?secret={secret}&issuer=Publishr&digits=6&period=30"
        });
    }

    private static async Task<IResult> TfaEnable(TwoFactorCodeBody body, ClaimsPrincipal principal,
        MySqlConnection db, TokenProtector protector)
    {
        var user = await CurrentTfaUser(principal, db);
        if (user is null) return Results.StatusCode(401);
        if (user.TwoFactorEnabled) return Err("ALREADY_ENABLED", 400);
        if (user.SecretEnc is null) return Err("SETUP_FIRST", 400);
        if (!CheckTotp(user, body.Code, protector)) return Err("BAD_CODE", 400);

        var plain = Enumerable.Range(0, 8).Select(_ => NewRecoveryCode()).ToList();
        var hashes = plain.Select(c => TokenService.Hash(c.Replace("-", ""))).ToList();
        var n = await db.ExecuteScalarAsync<int>("sp_2fa_enable",
            new { p_user_id = user.UserId, p_codes = JsonSerializer.Serialize(hashes) },
            commandType: CommandType.StoredProcedure);
        if (n == 0) return Err("SETUP_FIRST", 400);
        return Results.Ok(new { recoveryCodes = plain });
    }

    private static async Task<IResult> TfaDisable(TwoFactorCodeBody body, ClaimsPrincipal principal,
        MySqlConnection db, TokenProtector protector)
    {
        var user = await CurrentTfaUser(principal, db);
        if (user is null) return Results.StatusCode(401);
        if (!user.TwoFactorEnabled) return Err("NOT_ENABLED", 400);

        var ok = CheckTotp(user, body.Code, protector) || await ConsumeRecovery(db, user.UserId, body.Code);
        if (!ok) return Err("BAD_CODE", 400);

        await db.ExecuteAsync("sp_2fa_disable", new { p_user_id = user.UserId },
            commandType: CommandType.StoredProcedure);
        return Results.Ok(new { message = "Two-factor authentication disabled." });
    }

    private static bool CheckTotp(TwoFactorUserRow user, string? code, TokenProtector protector)
    {
        if (string.IsNullOrWhiteSpace(code) || user.SecretEnc is null) return false;
        var clean = code.Trim().Replace(" ", "");
        if (clean.Length != 6 || !clean.All(char.IsDigit)) return false;
        try
        {
            var secret = protector.Unprotect(user.SecretEnc, user.UserId);
            return new Totp(Base32Encoding.ToBytes(secret)).VerifyTotp(clean, out _, new VerificationWindow(1, 1));
        }
        catch
        {
            return false;
        }
    }

    private static async Task<bool> ConsumeRecovery(MySqlConnection db, string userId, string? code)
    {
        if (string.IsNullOrWhiteSpace(code)) return false;
        var clean = code.Trim().Replace("-", "").ToLowerInvariant();
        if (clean.Length < 8) return false;
        var n = await db.ExecuteScalarAsync<int>("sp_2fa_consume_recovery",
            new { p_user_id = userId, p_hash = TokenService.Hash(clean) },
            commandType: CommandType.StoredProcedure);
        return n > 0;
    }

    private static string NewRecoveryCode()
    {
        const string alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
        Span<char> chars = stackalloc char[10];
        for (var i = 0; i < chars.Length; i++) chars[i] = alphabet[RandomNumberGenerator.GetInt32(alphabet.Length)];
        return $"{new string(chars[..5])}-{new string(chars[5..])}";
    }

    private static string Hash(string raw) => TokenService.Hash(raw);

    private static Task<UserRow?> FindByEmail(MySqlConnection db, string email) =>
        db.QuerySingleOrDefaultAsync<UserRow?>("sp_auth_get_user_by_email", new { p_email = email },
            commandType: CommandType.StoredProcedure);

    private static async Task<TwoFactorUserRow?> GetTwoFactorUser(MySqlConnection db, string userId) =>
        await db.QuerySingleOrDefaultAsync<TwoFactorUserRow?>("sp_2fa_get_user", new { p_user_id = userId },
            commandType: CommandType.StoredProcedure);

    private static Task<TwoFactorUserRow?> CurrentTfaUser(ClaimsPrincipal principal, MySqlConnection db)
    {
        var id = principal.FindFirstValue("sub");
        return id is null ? Task.FromResult<TwoFactorUserRow?>(null) : GetTwoFactorUser(db, id);
    }

    internal static async Task SendEmailTokenAsync(MySqlConnection db, string userId, string email,
        string purpose, string subject, string text, string webBase, string linkPath, EmailSender mail, int hours)
    {
        var raw = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var expires = DateTime.UtcNow.AddHours(hours);
        await db.ExecuteAsync("sp_auth_set_action_token", new
        {
            p_user_id = userId,
            p_hash = Hash(raw),
            p_purpose = purpose,
            p_expires = expires
        }, commandType: CommandType.StoredProcedure);

        var link = webBase.TrimEnd('/') + linkPath + Uri.EscapeDataString(raw);
        await mail.SendAsync(email, subject,
            $"<p>{text}</p><p><a href=\"{link}\">Open link</a></p><p>Or paste: {link}</p>", link);
    }

    private static IResult Err(string code, int status) => Results.Json(new { error = code }, statusCode: status);
}