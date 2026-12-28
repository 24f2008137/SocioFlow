using System.Data;
using System.Security.Claims;
using Dapper;
using MySqlConnector;

public static class LogoutAll
{
    public static void MapLogoutAll(this WebApplication app)
    {
        // needs a signed-in browser; API keys are not accepted here
        app.MapPost("/api/auth/logout-all", async (ClaimsPrincipal user, MySqlConnection db, HttpContext http) =>
        {
            await db.ExecuteAsync("sp_auth_revoke_all_refresh",
                new { p_user_id = user.FindFirstValue("sub") }, commandType: CommandType.StoredProcedure);

            http.Response.Cookies.Delete("access_token",
                new CookieOptions { Path = "/", Secure = true, SameSite = SameSiteMode.Lax });
            http.Response.Cookies.Delete("refresh_token",
                new CookieOptions { Path = "/api/auth", Secure = true, SameSite = SameSiteMode.Strict });
            return Results.NoContent();
        }).RequireAuthorization();
    }
}
