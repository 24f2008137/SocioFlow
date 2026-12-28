using System.Data;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Dapper;
using MySqlConnector;

public class MediaRow
{
    public string MediaId { get; set; } = "";
    public string TenantId { get; set; } = "";
    public string FileId { get; set; } = "";
    public string ContentType { get; set; } = "";
}

public class TenantLimitsRow
{
    public int MaxUploadMb { get; set; }
    public string Status { get; set; } = "";
}

// Temporary signed links that Meta can fetch without logging in
public class MediaLinks(IConfiguration cfg)
{
    private string Sign(string id, long expires)
    {
        var master = Convert.FromBase64String(cfg["Crypto:MasterKey"]!);
        var key = HMACSHA256.HashData(master, Encoding.UTF8.GetBytes("media-links"));
        return Convert.ToHexString(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes($"{id}|{expires}")));
    }

    public string CreateFor(string id)
    {
        var expires = DateTimeOffset.UtcNow.AddHours(2).ToUnixTimeSeconds();
        var baseUrl = (DevTunnel.Url ?? cfg["Media:PublicBaseUrl"])?.TrimEnd('/')
            ?? throw new InvalidOperationException("The tunnel is not ready.");
        return $"{baseUrl}/media/{id}.jpg?exp={expires}&sig={Sign(id, expires)}";
    }

    public string Create(MediaRow media)
    {
        var id = media.MediaId;
        var ext = media.ContentType == "video/mp4" ? "mp4" : "jpg";
        var baseUrl = (DevTunnel.Url ?? cfg["Media:PublicBaseUrl"])?.TrimEnd('/')
            ?? throw new InvalidOperationException("Media:PublicBaseUrl is missing");
        var expires = DateTimeOffset.UtcNow.AddHours(2).ToUnixTimeSeconds();
        return $"{baseUrl}/media/{id}.{ext}?exp={expires}&sig={Sign(id, expires)}";
    }

    public bool IsValid(string id, long expires, string? sig) =>
        sig is not null && expires > DateTimeOffset.UtcNow.ToUnixTimeSeconds() &&
        CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(sig), Encoding.UTF8.GetBytes(Sign(id, expires)));
}

public static class MediaEndpoints
{
    private const long MaxImageBytes = 20L * 1024 * 1024;
    private const long MaxVideoBytes = 5L * 1024 * 1024 * 1024;
    public static readonly string CacheDir = Path.Combine(Path.GetTempPath(), "socioflow-media");

    public static void MapMediaEndpoints(this WebApplication app)
    {
        app.MapPost("/api/media", Upload).RequireAuthorization("UserOrKey").DisableAntiforgery()
            .WithMetadata(new RequestSizeLimitAttribute(MaxVideoBytes + 32L * 1024 * 1024));
        app.MapGet("/api/media/config", Config).RequireAuthorization("UserOrKey");
        app.MapMethods("/media/{id}.{ext}", ["GET", "HEAD"], Serve);
    }

    private static async Task<IResult> Config(ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = user.FindFirstValue("tenant_id");
        if (tenantId is null) return Results.StatusCode(403);
        var row = await db.QuerySingleOrDefaultAsync<TenantLimitsRow>("sp_tenant_upload_limits",
            new { p_tenant_id = tenantId }, commandType: CommandType.StoredProcedure);
        if (row is null || row.Status != "Active") return Results.StatusCode(403);
        return Results.Ok(new { maxImageMb = 20, maxVideoMb = (int)Math.Min(MaxVideoBytes / 1048576, row.MaxUploadMb) });
    }

    public static Task<MediaRow?> FindAsync(MySqlConnection db, string id) =>
        db.QuerySingleOrDefaultAsync<MediaRow?>("sp_media_get", new { p_media_id = id },
            commandType: CommandType.StoredProcedure);

    public static async Task RemoveAsync(MySqlConnection db, IMediaStore store, MediaRow row)
    {
        await store.DeleteAsync(row.FileId);
        await db.ExecuteAsync("sp_media_delete", new { p_media_id = row.MediaId },
            commandType: CommandType.StoredProcedure);
    }

    // the local copy, fetched from Drive again only if it is gone
    public static async Task<string?> LocalPathAsync(IMediaStore store, MediaRow media)
    {
        var path = Path.Combine(CacheDir, media.MediaId);
        if (File.Exists(path)) return path;
        using var res = await store.OpenAsync(media.FileId, null, CancellationToken.None);
        if (res is null) return null;
        Directory.CreateDirectory(CacheDir);
        var part = $"{path}.{Guid.NewGuid():N}";
        await using (var local = File.Create(part)) await res.Content.CopyToAsync(local);
        File.Move(part, path, overwrite: true);
        return path;
    }

    // returns null when the public link really delivers the file
    public static async Task<(string? Problem, long Size)> CheckLinkAsync(IHttpClientFactory httpf, string link)
    {
        // a fresh quick tunnel can take a minute for Cloudflare DNS to propagate
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, link);
                req.Headers.UserAgent.ParseAdd("SocioFlow-check");
                req.Headers.Range = new System.Net.Http.Headers.RangeHeaderValue(0, 0);
                using var res = await httpf.CreateClient("meta")
                    .SendAsync(req, HttpCompletionOption.ResponseHeadersRead);
                var type = res.Content.Headers.ContentType?.MediaType;
                Console.WriteLine($"LINK CHECK: {(int)res.StatusCode} {type}");
                if (res.IsSuccessStatusCode && type is "image/jpeg" or "video/mp4")
                    return (null, res.Content.Headers.ContentRange?.Length ?? 0);
                return ($"Public link problem: got {(int)res.StatusCode} {type}. Check the tunnel.", 0);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                Console.WriteLine($"LINK CHECK failed ({attempt}/3): {ex.Message}");
                if (attempt == 3) return ("Public link could not be reached. Check the tunnel.", 0);
                await Task.Delay(TimeSpan.FromSeconds(10));
            }
        }
    }

    private static async Task<IResult> Upload(IFormFile file, ClaimsPrincipal user,
        MySqlConnection db, IMediaStore store)
    {
        var tenantId = user.FindFirstValue("tenant_id");
        if (tenantId is null || !(user.HasClaim("role", "Owner") || user.HasClaim("role", "ApiKey")))
            return Results.StatusCode(403);

        var limits = await db.QuerySingleOrDefaultAsync<TenantLimitsRow>("sp_tenant_upload_limits",
            new { p_tenant_id = tenantId }, commandType: CommandType.StoredProcedure);
        if (limits is null || limits.Status != "Active") return Results.StatusCode(403);
        var maxUploadBytes = Math.Min(MaxVideoBytes, (long)limits.MaxUploadMb * 1048576L);
        if (file.Length is 0 or > MaxVideoBytes)
            return Results.Json(new { error = "VIDEO_TOO_LARGE" }, statusCode: 413);
        if (file.Length > maxUploadBytes)
            return Results.Json(new { error = "UPLOAD_PLAN_LIMIT", maxVideoMb = maxUploadBytes / 1048576 }, statusCode: 413);

        var head = new byte[13];
        int read;
        await using (var peek = file.OpenReadStream())
            read = await peek.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false);
        // check the real content, not the file name
        var isJpeg = read > 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF;
        var isMp4 = read > 12 && head.AsSpan(4, 4).SequenceEqual("ftyp"u8);
        if (!isJpeg && !isMp4) return Results.BadRequest(new { error = "JPEG_OR_MP4_ONLY" });
        if (isJpeg && file.Length > MaxImageBytes) return Results.BadRequest(new { error = "IMAGE_MAX_20_MB" });
        var type = isJpeg ? "image/jpeg" : "video/mp4";

        // keep a local copy, so publishing does not download it from Drive again
        var id = Guid.CreateVersion7().ToString();
        Directory.CreateDirectory(CacheDir);
        var path = Path.Combine(CacheDir, id);
        await using (var local = File.Create(path)) await file.CopyToAsync(local);

        string? fileId = null;
        try
        {
            await using (var stream = File.OpenRead(path))
                fileId = await store.UploadAsync(stream, type, $"socioflow-{id}.{(isJpeg ? "jpg" : "mp4")}");
            await db.ExecuteAsync("sp_media_add",
                new { p_media_id = id, p_tenant_id = tenantId, p_file_id = fileId, p_content_type = type, p_size_bytes = file.Length },
                commandType: CommandType.StoredProcedure);
        }
        catch (MySqlException ex)
        {
            if (fileId is not null) try { await store.DeleteAsync(fileId); } catch { }
            try { File.Delete(path); } catch { }
            if (ex.Message.Contains("UPLOAD_PLAN_LIMIT"))
                return Results.Json(new { error = "UPLOAD_PLAN_LIMIT" }, statusCode: 413);
            if (ex.Message.Contains("STORAGE_QUOTA_EXCEEDED"))
                return Results.Json(new { error = "STORAGE_QUOTA_EXCEEDED" }, statusCode: 403);
            throw;
        }

        return Results.Json(new { mediaId = id }, statusCode: 201);
    }

    // passes the file from Drive to the visitor piece by piece
    private static async Task<IResult> Serve(string id, long exp, string? sig, MediaLinks links,
        MySqlConnection db, IMediaStore store, HttpContext http)
    {
        if (!links.IsValid(id, exp, sig)) return Results.NotFound();
        if (id.Contains('_'))
        {
            var local = Path.Combine(MediaEndpoints.CacheDir, Path.GetFileName(id));
            return File.Exists(local) ? Results.File(local, "image/jpeg") : Results.NotFound();
        }
        var row = await FindAsync(db, id);
        if (row is null) return Results.NotFound();

        var stop = http.RequestAborted;
        using var file = await store.OpenAsync(row.FileId, http.Request.Headers.Range.ToString(), stop);
        if (file is null) return Results.NotFound();

        http.Response.StatusCode = (int)file.StatusCode;
        http.Response.ContentType = row.ContentType;
        http.Response.ContentLength = file.Content.Headers.ContentLength;
        http.Response.Headers.AcceptRanges = "bytes";
        if (file.Content.Headers.ContentRange is { } contentRange)
            http.Response.Headers.ContentRange = contentRange.ToString();

        if (!HttpMethods.IsHead(http.Request.Method))
        {
            try { await file.Content.CopyToAsync(http.Response.Body, stop); }
            catch (OperationCanceledException) { } // the visitor stopped downloading
        }
        return Results.Empty;
    }
}

// removes files that were uploaded but never published
public class MediaCleanup(IServiceScopeFactory scopes) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<MySqlConnection>();
                var store = scope.ServiceProvider.GetRequiredService<IMediaStore>();
                var old = await db.QueryAsync<MediaRow>("sp_media_expired", commandType: CommandType.StoredProcedure);
                foreach (var row in old) await MediaEndpoints.RemoveAsync(db, store, row);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Media cleanup failed: {ex.GetType().Name}");
            }
        }
        while (await timer.WaitForNextTickAsync(stop));
    }
}