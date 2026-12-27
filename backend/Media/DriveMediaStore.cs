using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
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

    private string Setting(string key) =>
        cfg[key] ?? throw new InvalidOperationException($"{key} is missing");

    private async Task<HttpClient> ClientAsync()
    {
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
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", json.GetProperty("access_token").GetString());
        return client;
    }

    public async Task<string> UploadAsync(Stream data, string contentType, string name)
    {
        var client = await ClientAsync();

        using var start = await client.PostAsJsonAsync(
            "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", new { name });
        start.EnsureSuccessStatusCode();

        var content = new StreamContent(data); // sent in pieces, not loaded into memory
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        using var res = await client.PutAsync(start.Headers.Location, content);
        res.EnsureSuccessStatusCode();
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        return json.GetProperty("id").GetString()!;
    }

    public async Task<HttpResponseMessage?> OpenAsync(string fileId, string? range, CancellationToken stop)
    {
        var client = await ClientAsync();
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{Api}/{fileId}?alt=media");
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
        var client = await ClientAsync();
        using var res = await client.DeleteAsync($"{Api}/{fileId}");
        if (res.StatusCode != HttpStatusCode.NotFound) res.EnsureSuccessStatusCode();
    }
}
