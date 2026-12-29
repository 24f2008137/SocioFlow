using System.Data;
using System.Text.RegularExpressions;
using Dapper;
using MySqlConnector;

// Turns a public Google Drive share link into a normal upload
public static class DriveImport
{
    private const long MaxImage = 20L * 1024 * 1024, MaxVideo = 5L * 1024 * 1024 * 1024;

    public static string? FileId(string link)
    {
        if (!Uri.TryCreate(link, UriKind.Absolute, out var uri) || uri.Host != "drive.google.com") return null;
        var match = Regex.Match(link, @"(?:/file/d/|[?&]id=)([A-Za-z0-9_-]{10,})");
        return match.Success ? match.Groups[1].Value : null;
    }

    public static async Task<(string? MediaId, string? Error)> RunAsync(IHttpClientFactory httpf,
        IMediaStore store, MySqlConnection db, string tenantId, string fileId)
    {
        var limits = await db.QuerySingleOrDefaultAsync<TenantLimitsRow>("sp_tenant_upload_limits",
            new { p_tenant_id = tenantId }, commandType: CommandType.StoredProcedure);
        if (limits is null || limits.Status != "Active") return (null, "TENANT_INACTIVE");
        var maxUploadBytes = Math.Min(MaxVideo, (long)limits.MaxUploadMb * 1048576L);

        // the address is built from the file id only, never from the whole link
        var url = $"https://drive.usercontent.google.com/download?id={fileId}&export=download&confirm=t";
        using var res = await httpf.CreateClient("drive").GetAsync(url, HttpCompletionOption.ResponseHeadersRead);
        if (!res.IsSuccessStatusCode || res.Content.Headers.ContentType?.MediaType == "text/html")
            return (null, "Drive link is not public. Share it as \"Anyone with the link\".");

        var id = Guid.CreateVersion7().ToString();
        Directory.CreateDirectory(MediaEndpoints.CacheDir);
        var path = Path.Combine(MediaEndpoints.CacheDir, id);
        var keep = false;
        string? copy = null;
        try
        {
            // stop as soon as the file is larger than allowed
            await using (var source = await res.Content.ReadAsStreamAsync())
            await using (var local = File.Create(path))
            {
                var buffer = new byte[81920];
                int n;
                while ((n = await source.ReadAsync(buffer)) > 0)
                {
                    await local.WriteAsync(buffer.AsMemory(0, n));
                    if (local.Length > maxUploadBytes) return (null, "UPLOAD_PLAN_LIMIT");
                }
            }

            await using var file = File.OpenRead(path);
            var fileLen = file.Length;
            var head = new byte[13];
            var read = await file.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false);
            var isJpeg = read > 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF;
            var isMp4 = read > 12 && head.AsSpan(4, 4).SequenceEqual("ftyp"u8);
            if (!isJpeg && !isMp4) return (null, "Drive file must be a JPEG or MP4.");
            if (isJpeg && fileLen > MaxImage) return (null, "Images must be 20 MB or less.");

            file.Position = 0;
            var type = isJpeg ? "image/jpeg" : "video/mp4";
            copy = await store.UploadAsync(file, type, $"socioflow-{id}.{(isJpeg ? "jpg" : "mp4")}");
            try
            {
                await db.ExecuteAsync("sp_media_add",
                    new { p_media_id = id, p_tenant_id = tenantId, p_file_id = copy, p_content_type = type, p_size_bytes = fileLen },
                    commandType: CommandType.StoredProcedure);
            }
            catch (MySqlException ex)
            {
                if (copy is not null) { try { await store.DeleteAsync(copy); } catch { } copy = null; }
                if (ex.Message.Contains("UPLOAD_PLAN_LIMIT")) return (null, "UPLOAD_PLAN_LIMIT");
                if (ex.Message.Contains("STORAGE_QUOTA_EXCEEDED")) return (null, "STORAGE_QUOTA_EXCEEDED");
                throw;
            }
            keep = true;
            return (id, null);
        }
        finally
        {
            if (!keep)
            {
                try { File.Delete(path); } catch { }
            }
        }
    }
}