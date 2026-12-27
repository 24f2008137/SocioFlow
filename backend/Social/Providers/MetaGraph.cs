using System.Net.Http.Headers;
using System.Text.Json;

public record GraphResponse(bool Ok, JsonElement Body, string? Error);

public class MetaGraph(IHttpClientFactory httpf, IConfiguration cfg)
{
    public string Version => cfg["Meta:GraphVersion"] ?? "v23.0";

    public async Task<GraphResponse> SendAsync(HttpMethod method, string path, string? token,
        Dictionary<string, string>? form = null)
    {
        using var req = new HttpRequestMessage(method, $"{Version}/{path}");
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (form is not null) req.Content = new FormUrlEncodedContent(form);

        return await ReadAsync(req);
    }

    // Meta downloads the video itself from fileUrl
    public async Task<GraphResponse> UploadFromUrlAsync(string uploadUrl, string token, string fileUrl)
    {
        var uri = new Uri(uploadUrl);
        // never send the token anywhere else
        if (uri.Scheme != "https" || uri.Host != "rupload.facebook.com")
            return new(false, default, "Unexpected upload address.");
        using var req = new HttpRequestMessage(HttpMethod.Post, uri);
        req.Headers.Authorization = new AuthenticationHeaderValue("OAuth", token);
        req.Headers.Add("file_url", fileUrl);
        return await ReadAsync(req);
    }

    // sends the video bytes to Meta's upload server
    public async Task<GraphResponse> UploadFileAsync(string uploadUrl, string token, string filePath)
    {
        var uri = new Uri(uploadUrl);
        if (uri.Scheme != "https" || uri.Host != "rupload.facebook.com")
            return new(false, default, "Unexpected upload address.");
        await using var file = File.OpenRead(filePath);
        using var req = new HttpRequestMessage(HttpMethod.Post, uri) { Content = new StreamContent(file) };
        req.Headers.Authorization = new AuthenticationHeaderValue("OAuth", token);
        req.Headers.Add("offset", "0");
        req.Headers.Add("file_size", file.Length.ToString());
        return await ReadAsync(req);
    }

    // Facebook Page video in chunks; Meta decides the size of each chunk
    public async Task<(string? VideoId, string? Error)> UploadPageVideoAsync(string pageId, string token,
        string filePath, string description)
    {
        var url = $"https://graph-video.facebook.com/{Version}/{pageId}/videos";
        await using var file = File.OpenRead(filePath);

        var started = await PostFormAsync(url, token, new()
        {
            ["upload_phase"] = "start",
            ["file_size"] = file.Length.ToString()
        });
        if (!started.Ok) return (null, $"Upload start: {started.Error}");
        var session = Text(started.Body, "upload_session_id")!;
        var videoId = Text(started.Body, "video_id");
        var start = long.Parse(Text(started.Body, "start_offset")!);
        var end = long.Parse(Text(started.Body, "end_offset")!);

        while (start < end)
        {
            var chunk = new byte[end - start];
            file.Position = start;
            await file.ReadExactlyAsync(chunk);

            // sending the same chunk again is safe, so try up to 3 times
            GraphResponse sent = new(false, default, null);
            for (var attempt = 1; attempt <= 3 && !sent.Ok; attempt++)
            {
                if (attempt > 1) await Task.Delay(3000);
                using var form = new MultipartFormDataContent
                {
                    { new StringContent("transfer"), "upload_phase" },
                    { new StringContent(session), "upload_session_id" },
                    { new StringContent(start.ToString()), "start_offset" },
                    { new ByteArrayContent(chunk), "video_file_chunk", "chunk.mp4" }
                };
                try { sent = await SendContentAsync(url, token, form); }
                catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
                {
                    sent = new(false, default, ex.Message);
                }
            }
            if (!sent.Ok) return (null, $"Upload stopped at {start / 1048576} MB: {sent.Error}");
            start = long.Parse(Text(sent.Body, "start_offset")!);
            end = long.Parse(Text(sent.Body, "end_offset")!);
            Console.WriteLine($"Facebook upload: {start / 1048576} of {file.Length / 1048576} MB");
        }

        var finished = await PostFormAsync(url, token, new()
        {
            ["upload_phase"] = "finish",
            ["upload_session_id"] = session,
            ["description"] = description
        });
        return finished.Ok ? (videoId, null) : (null, $"Upload finish: {finished.Error}");
    }

    private async Task<GraphResponse> PostFormAsync(string url, string token, Dictionary<string, string> fields)
    {
        using var content = new FormUrlEncodedContent(fields);
        return await SendContentAsync(url, token, content);
    }

    private async Task<GraphResponse> SendContentAsync(string url, string token, HttpContent content)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, url) { Content = content };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await ReadAsync(req);
    }

    private async Task<GraphResponse> ReadAsync(HttpRequestMessage req)
    {
        using var res = await httpf.CreateClient("meta").SendAsync(req);
        var text = await res.Content.ReadAsStringAsync();
        JsonElement body;
        try
        {
            using var doc = JsonDocument.Parse(text);
            body = doc.RootElement.Clone();
        }
        catch (JsonException)
        {
            var reply = $"Meta returned {(int)res.StatusCode} with an unreadable reply";
            Console.WriteLine($"Meta error: {reply}: {text[..Math.Min(text.Length, 300)]}");
            return new(false, default, reply + ".");
        }
        if (res.IsSuccessStatusCode) return new(true, body, null);

        var error = body.TryGetProperty("error", out var e) && e.TryGetProperty("message", out var m)
            ? m.GetString()
            : $"Meta returned {(int)res.StatusCode}: {body.GetRawText()}";
        Console.WriteLine($"Meta error: {error}");
        return new(false, body, error);
    }

    public static string? Text(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) ? v.GetString() : null;

    public static string? PagePicture(JsonElement page) =>
        page.TryGetProperty("picture", out var p) && p.TryGetProperty("data", out var d) ? Text(d, "url") : null;
}