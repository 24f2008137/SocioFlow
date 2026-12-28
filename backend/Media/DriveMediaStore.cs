using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

// Swap the storage later by writing another IMediaStore
public interface IMediaStore
{
    Task<string> UploadAsync(Stream data, string contentType, string name);
    // the caller disposes the response; null means the file is gone
    Task<HttpResponseMessage?> OpenAsync(string fileId, string? range, CancellationToken stop);
    Task DeleteAsync(string fileId);
}

public class DriveMediaStore(IHttpClientFactory httpf, IConfiguration cfg) : IMediaStore
{
    private const string Api = "https://www.googleapis.com/drive/v3/files";
    private readonly SemaphoreSlim gate = new(1, 1);
    private string? token;
    private DateTime tokenExpiresAt = DateTime.MinValue;

    private string Setting(string key) =>
        cfg[key] ?? throw new InvalidOperationException($"{key} is missing");

    private async Task<string> AccessTokenAsync()
    {
        await gate.WaitAsync();
        try
        {
            if (token is not null && DateTime.UtcNow < tokenExpiresAt.AddMinutes(-2)) return token;

            var client = httpf.CreateClient("drive");
            using var res = await client.PostAsync("https://oauth2.googleapis.com/token", new FormUrlEncodedContent(
                new Dictionary<string, string>
                {
                    ["client_id"] = Setting("Google:ClientId"),
                    ["client_secret"] = Setting("Google:ClientSecret"),
                    ["refresh_token"] = Setting("Drive:RefreshToken"),
                    ["grant_type"] = "refresh_token"
                }));
            res.EnsureSuccessStatusCode();
            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
            token = doc.RootElement.GetProperty("access_token").GetString()!;
            var secs = doc.RootElement.TryGetProperty("expires_in", out var exp) ? exp.GetInt32() : 3600;
            tokenExpiresAt = DateTime.UtcNow.AddSeconds(secs);
            return token;
        }
        finally { gate.Release(); }
    }

    private async Task<HttpRequestMessage> RequestAsync(HttpMethod method, string url)
    {
        var req = new HttpRequestMessage(method, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await AccessTokenAsync());
        return req;
    }

    public async Task<string> UploadAsync(Stream data, string contentType, string name)
    {
        using var init = await RequestAsync(HttpMethod.Post,
            "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id");
        init.Content = new StringContent(JsonSerializer.Serialize(new { name }), Encoding.UTF8, "application/json");
        init.Headers.TryAddWithoutValidation("X-Upload-Content-Type", contentType);
        if (data.CanSeek) init.Headers.TryAddWithoutValidation("X-Upload-Content-Length", data.Length.ToString());

        using var start = await httpf.CreateClient("drive").SendAsync(init);
        start.EnsureSuccessStatusCode();
        if (start.Headers.Location is null) throw new InvalidOperationException("Drive gave no upload session URL.");

        var result = await ResumableUpload.PutAsync(httpf.CreateClient("drive"), start.Headers.Location,
            data, contentType, await AccessTokenAsync());
        if (!result.Ok) throw new InvalidOperationException("Drive upload failed: " + (result.Error ?? result.Body));

        using var doc = JsonDocument.Parse(result.Body);
        return doc.RootElement.GetProperty("id").GetString()!;
    }

    public async Task<HttpResponseMessage?> OpenAsync(string fileId, string? range, CancellationToken stop)
    {
        var client = httpf.CreateClient("drive");
        using var req = await RequestAsync(HttpMethod.Get, $"{Api}/{fileId}?alt=media");
        if (!string.IsNullOrEmpty(range)) req.Headers.TryAddWithoutValidation("Range", range);
        var res = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, stop);
        if (res.IsSuccessStatusCode || res.StatusCode == HttpStatusCode.RequestedRangeNotSatisfiable) return res;

        using (res)
        {
            if (res.StatusCode == HttpStatusCode.NotFound) return null;
            res.EnsureSuccessStatusCode();
            return null;
        }
    }

    public async Task DeleteAsync(string fileId)
    {
        using var req = await RequestAsync(HttpMethod.Delete, $"{Api}/{fileId}");
        using var res = await httpf.CreateClient("drive").SendAsync(req);
        if (res.StatusCode != HttpStatusCode.NotFound) res.EnsureSuccessStatusCode();
    }
}