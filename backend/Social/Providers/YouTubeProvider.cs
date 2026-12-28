using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;

// The stored token is Google's refresh token; a short access token is made when needed
public class YouTubeProvider(IHttpClientFactory httpf, IConfiguration cfg) : ISocialProvider, IConnectProvider
{
    public string Platform => "YouTube";

    private string Redirect => cfg["YouTube:RedirectUri"] ?? "https://localhost:4200/api/connect/youtube/callback";
    private HttpClient Client() => httpf.CreateClient("drive"); // has the long timeout

    public string AuthorizeUrl(string state) => QueryHelpers.AddQueryString(
        "https://accounts.google.com/o/oauth2/v2/auth", new Dictionary<string, string?>
        {
            ["client_id"] = cfg["Google:ClientId"],
            ["redirect_uri"] = Redirect,
            ["response_type"] = "code",
            ["scope"] = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
            ["access_type"] = "offline",
            ["prompt"] = "consent select_account",
            ["state"] = state
        });

    private async Task<JsonElement?> TokenAsync(Dictionary<string, string> form)
    {
        form["client_id"] = cfg["Google:ClientId"]!;
        form["client_secret"] = cfg["Google:ClientSecret"]!;
        using var res = await Client().PostAsync("https://oauth2.googleapis.com/token", new FormUrlEncodedContent(form));
        return res.IsSuccessStatusCode ? await res.Content.ReadFromJsonAsync<JsonElement>() : null;
    }

    private async Task<string?> AccessAsync(string refreshToken) =>
        (await TokenAsync(new() { ["grant_type"] = "refresh_token", ["refresh_token"] = refreshToken }))
            ?.GetProperty("access_token").GetString();

    private async Task<(string Id, ProfileInfo Profile)?> ChannelAsync(string access)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get,
            "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        using var res = await Client().SendAsync(req);
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        if (!res.IsSuccessStatusCode || !json.TryGetProperty("items", out var items) || items.GetArrayLength() == 0)
        {
            Console.WriteLine($"YouTube channel: {json}");
            return null;
        }
        var snippet = items[0].GetProperty("snippet");
        var handle = snippet.TryGetProperty("customUrl", out var c) ? c.GetString() : null;
        var picture = snippet.GetProperty("thumbnails").GetProperty("default").GetProperty("url").GetString();
        return (items[0].GetProperty("id").GetString()!,
            new(snippet.GetProperty("title").GetString()!, handle, picture));
    }

    public async Task<List<DiscoveredAccount>?> DiscoverAsync(string code)
    {
        var tokens = await TokenAsync(new()
        {
            ["grant_type"] = "authorization_code", ["code"] = code, ["redirect_uri"] = Redirect
        });
        if (tokens is null || !tokens.Value.TryGetProperty("refresh_token", out var refresh)) return null;
        var channel = await ChannelAsync(tokens.Value.GetProperty("access_token").GetString()!);
        if (channel is null) return null;
        var (id, p) = channel.Value;
        return [new("YouTube", id, p.DisplayName, p.Username, p.PictureUrl, null, refresh.GetString()!)];
    }

    public async Task<ProfileInfo?> GetProfileAsync(string externalId, string token)
    {
        var access = await AccessAsync(token);
        return access is null ? null : (await ChannelAsync(access))?.Profile;
    }

    public async Task<PublishResult> PublishAsync(string externalId, string token, PostContent post)
    {
        if (post.Story) return PublishResult.Fail("YouTube has no stories here.");
        if (post.VideoPath is null) return PublishResult.Fail("YouTube needs an uploaded video file or Drive link.");
        var access = await AccessAsync(token);
        if (access is null) return PublishResult.Fail("YouTube sign-in expired. Connect the channel again.");

        var title = (string.IsNullOrWhiteSpace(post.Title) ? post.Text.Split('\n')[0] : post.Title).Replace("<", "").Replace(">", "").Trim();
        if (title.Length == 0) title = "New video";
        if (title.Length > 100) title = title[..100];

        var privacy = post.Privacy ?? cfg["YouTube:Privacy"] ?? "public";
        if (privacy is not ("public" or "unlisted" or "private")) return PublishResult.Fail("Unknown visibility.");

        await using var file = File.OpenRead(post.VideoPath);
        using var start = new HttpRequestMessage(HttpMethod.Post,
            "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status")
        {
            Content = JsonContent.Create(new
            {
                snippet = new { title, description = post.Text.Replace("<", "").Replace(">", "") },
                status = new
                {
                    privacyStatus = privacy,
                    selfDeclaredMadeForKids = post.MadeForKids
                }
            })
        };
        start.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        start.Headers.Add("X-Upload-Content-Type", "video/mp4");
        start.Headers.Add("X-Upload-Content-Length", file.Length.ToString());
        using var session = await Client().SendAsync(start);
        if (!session.IsSuccessStatusCode || session.Headers.Location is null) return await FailAsync(session);

        using var put = new HttpRequestMessage(HttpMethod.Put, session.Headers.Location)
        {
            Content = new StreamContent(file)
        };
        put.Content.Headers.ContentType = new MediaTypeHeaderValue("video/mp4");
        put.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        using var res = await Client().SendAsync(put);
        if (!res.IsSuccessStatusCode) return await FailAsync(res);
        var video = await res.Content.ReadFromJsonAsync<JsonElement>();
        return PublishResult.Ok(video.GetProperty("id").GetString()!);
    }

    private static async Task<PublishResult> FailAsync(HttpResponseMessage res)
    {
        var text = await res.Content.ReadAsStringAsync();
        Console.WriteLine($"YouTube error: {text}");
        return PublishResult.Fail($"YouTube returned {(int)res.StatusCode}: {text[..Math.Min(text.Length, 200)]}");
    }
}
