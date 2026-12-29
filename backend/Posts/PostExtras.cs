using System.Security.Claims;
using System.Text.Json;
using Dapper;
using MySqlConnector;

// Workspace name, publishing and deleting drafts, and "open the published post"
public static class PostExtras
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    public static void MapPostExtras(this WebApplication app)
    {
        var g = app.MapGroup("/api").RequireAuthorization("UserOrKey");
        g.MapGet("/workspace", Workspace);
        g.MapPost("/posts/{id}/publish", PublishDraft);
        g.MapDelete("/posts/{id}/draft", DeleteDraft);
        g.MapGet("/posts/{id}/open/{accountId}", Open);
    }

    private static string? Tenant(ClaimsPrincipal u) =>
        u.HasClaim("role", "Owner") || u.HasClaim("role", "ApiKey") ? u.FindFirstValue("tenant_id") : null;

    private static async Task<IResult> Workspace(ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var name = await db.ExecuteScalarAsync<string?>(
            "SELECT name FROM tenants WHERE tenant_id = @tenantId", new { tenantId });
        return Results.Ok(new { name });
    }

    // the same job goes into the queue, so no second card appears
    private static async Task<IResult> PublishDraft(string id, ClaimsPrincipal user,
        MySqlConnection db, PostQueue queue)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var json = await db.ExecuteScalarAsync<string?>(
            "SELECT request_json FROM publish_jobs WHERE tenant_id = @tenantId AND job_id = @id AND status = 'Draft'",
            new { tenantId, id });
        if (json is null) return Results.NotFound();

        var body = JsonSerializer.Deserialize<CreatePostRequest>(json, Web)! with { Draft = false, PublishAt = null };
        var empty = string.IsNullOrWhiteSpace(body.Content)
            && body.Captions?.Values.Any(v => !string.IsNullOrWhiteSpace(v)) != true
            && body.MediaIds is not { Count: > 0 } && body.MediaUrls is not { Count: > 0 };
        if (empty) return Results.BadRequest(new { error = "EMPTY_POST" });

        // only one click can win, so a draft is never posted twice
        var claimed = await db.ExecuteAsync(
            "UPDATE publish_jobs SET status = 'Queued', request_json = @request, updated_at = UTC_TIMESTAMP(3) " +
            "WHERE tenant_id = @tenantId AND job_id = @id AND status = 'Draft'",
            new { tenantId, id, request = JsonSerializer.Serialize(body, Web) });
        if (claimed == 0) return Results.Conflict(new { error = "ALREADY_PUBLISHING" });

        await queue.Jobs.Writer.WriteAsync(new(id, tenantId, body));
        return Results.Json(new { jobId = id, status = "Queued" }, statusCode: 202);
    }

    private static async Task<IResult> DeleteDraft(string id, ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var n = await db.ExecuteAsync(
            "DELETE FROM publish_jobs WHERE tenant_id = @tenantId AND job_id = @id AND status = 'Draft'",
            new { tenantId, id });
        return n > 0 ? Results.NoContent() : Results.NotFound();
    }

    // sends the browser to the post on the platform itself
    private static async Task<IResult> Open(string id, string accountId, ClaimsPrincipal user,
        MySqlConnection db, TokenProtector prot, MetaGraph graph)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var json = await db.ExecuteScalarAsync<string?>(
            "SELECT result_json FROM publish_jobs WHERE tenant_id = @tenantId AND job_id = @id",
            new { tenantId, id });
        var result = JsonSerializer.Deserialize<List<TargetResult>>(json ?? "[]", Web)!
            .FirstOrDefault(r => r.AccountId == accountId && r.Success && !string.IsNullOrEmpty(r.PostId));
        if (result?.PostId is not { } postId) return Results.NotFound();

        if (result.Platform == "YouTube") return Results.Redirect($"https://youtu.be/{Uri.EscapeDataString(postId)}");

        string? link = null;
        var account = await SocialEndpoints.FindAccount(db, tenantId, accountId);
        if (account is not null)
        {
            var field = result.Platform == "Instagram" ? "permalink" : "permalink_url";
            var res = await graph.SendAsync(HttpMethod.Get, $"{Uri.EscapeDataString(postId)}?fields={field}",
                SocialEndpoints.Open(prot, tenantId, account));
            if (res.Ok) link = MetaGraph.Text(res.Body, field);
        }
        if (link?.StartsWith('/') == true) link = "https://www.facebook.com" + link;
        if (link is null && result.Platform == "Facebook")
            link = $"https://www.facebook.com/{Uri.EscapeDataString(postId)}";

        return link is not null && link.StartsWith("https://")
            ? Results.Redirect(link)
            : Results.NotFound(new { error = "LINK_NOT_AVAILABLE" });
    }
}
