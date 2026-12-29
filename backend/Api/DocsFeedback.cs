using System.Security.Claims;
using Dapper;
using MySqlConnector;

// Placeholder for the API reference, plus the feedback box in the top bar.
public static class DocsFeedbackEndpoints
{
    public static void MapDocsFeedbackEndpoints(this WebApplication app)
    {
        // stays public until the reference is written
        app.MapGet("/api/docs", () => Results.Ok(new
        {
            status = "coming-soon",
            message = "API documentation is coming soon.",
            endpoints = new[] { "GET /api/docs" }
        })).AllowAnonymous();

        app.MapPost("/api/feedback", Save).RequireAuthorization("UserOrKey");
    }

    private static async Task<IResult> Save(FeedbackBody body, ClaimsPrincipal user, MySqlConnection db)
    {
        var message = body.Message?.Trim();
        if (string.IsNullOrEmpty(message)) return Results.BadRequest(new { error = "EMPTY_FEEDBACK" });
        if (message.Length > 2000) message = message[..2000];
        await db.ExecuteAsync(
            "INSERT INTO feedback (feedback_id, tenant_id, user_id, message) VALUES (@id, @tenantId, @userId, @message)",
            new
            {
                id = Guid.CreateVersion7().ToString(),
                tenantId = user.FindFirstValue("tenant_id"),
                userId = user.FindFirstValue("sub"),
                message
            });
        return Results.Ok(new { ok = true });
    }
}

public record FeedbackBody(string? Message);
