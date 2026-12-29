using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;

public class FacebookProvider(MetaGraph graph, IConfiguration cfg) : ISocialProvider, IConnectProvider
{
    private const string DefaultScopes =
        "pages_show_list,pages_manage_posts,pages_read_engagement,pages_manage_engagement,read_insights," +
        "instagram_basic,instagram_content_publish,instagram_manage_insights,instagram_manage_comments";
    private const string PageFields =
        "id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}";

    public string Platform => "Facebook";

    public async Task<PublishResult> PublishAsync(string externalId, string token, PostContent post)
    {
        if (post.MediaCount > 1) return PublishResult.Fail("Only one photo or video is supported for now.");
        if (post.Story)
        {
            if (post.MediaCount == 0) return PublishResult.Fail("A story needs a photo or video.");
            return post.IsVideo
                ? await VideoStoryAsync(externalId, token, post)
                : await PhotoStoryAsync(externalId, token, post.MediaUrls[0]);
        }
        if (post.Type == "reel") return await ReelAsync(externalId, token, post);

        PublishResult result;
        if (post.VideoPath is not null)
        {
            var (videoId, error) = await graph.UploadPageVideoAsync(externalId, token, post.VideoPath, post.Text);
            result = error is null ? PublishResult.Ok(videoId ?? "") : PublishResult.Fail(error);
        }
        else if (post.IsVideo)
            result = await PostAsync($"{externalId}/videos", token,
                new() { ["file_url"] = post.MediaUrls[0], ["description"] = post.Text });
        else if (post.MediaUrls.Count == 1)
            result = await PostAsync($"{externalId}/photos", token,
                new() { ["url"] = post.MediaUrls[0], ["caption"] = post.Text });
        else
            result = await PostAsync($"{externalId}/feed", token, new() { ["message"] = post.Text });

        // the first comment is best effort: the post itself already went out
        if (result.Success && result.PostId is { Length: > 0 } && !string.IsNullOrWhiteSpace(post.FirstComment))
        {
            var comment = await graph.SendAsync(HttpMethod.Post, $"{result.PostId}/comments", token,
                new() { ["message"] = post.FirstComment });
            if (!comment.Ok) Console.WriteLine($"Facebook first comment failed: {comment.Error}");
        }
        return result;
    }

    // Page Reels use the same three-phase upload as video stories
    private async Task<PublishResult> ReelAsync(string pageId, string token, PostContent post)
    {
        if (!post.IsVideo) return PublishResult.Fail("Facebook Reels need a video.");
        var start = await graph.SendAsync(HttpMethod.Post, $"{pageId}/video_reels", token,
            new() { ["upload_phase"] = "start", ["video_format"] = "mp4" });
        if (!start.Ok) return PublishResult.Fail(start.Error!);

        var uploadUrl = MetaGraph.Text(start.Body, "upload_url")!;
        var upload = post.VideoPath is not null
            ? await graph.UploadFileAsync(uploadUrl, token, post.VideoPath)
            : await graph.UploadFromUrlAsync(uploadUrl, token, post.MediaUrls[0]);
        if (!upload.Ok) return PublishResult.Fail(upload.Error!);

        return await PostAsync($"{pageId}/video_reels", token, new()
        {
            ["upload_phase"] = "finish",
            ["video_id"] = MetaGraph.Text(start.Body, "video_id")!,
            ["video_state"] = "PUBLISHED"
        });
    }

    private async Task<PublishResult> PostAsync(string path, string token, Dictionary<string, string> form)
    {
        var res = await graph.SendAsync(HttpMethod.Post, path, token, form);
        if (!res.Ok) return PublishResult.Fail(res.Error!);
        return PublishResult.Ok(MetaGraph.Text(res.Body, "post_id") ?? MetaGraph.Text(res.Body, "id") ?? "");
    }

    private async Task<PublishResult> PhotoStoryAsync(string pageId, string token, string url)
    {
        // upload the photo without posting it to the feed, then turn it into a story
        var photo = await graph.SendAsync(HttpMethod.Post, $"{pageId}/photos", token,
            new() { ["url"] = url, ["published"] = "false" });
        if (!photo.Ok) return PublishResult.Fail(photo.Error!);
        return await PostAsync($"{pageId}/photo_stories", token,
            new() { ["photo_id"] = MetaGraph.Text(photo.Body, "id")! });
    }

    private async Task<PublishResult> VideoStoryAsync(string pageId, string token, PostContent post)
    {
        var start = await graph.SendAsync(HttpMethod.Post, $"{pageId}/video_stories", token,
            new() { ["upload_phase"] = "start" });
        if (!start.Ok) return PublishResult.Fail(start.Error!);

        var uploadUrl = MetaGraph.Text(start.Body, "upload_url")!;
        var upload = post.VideoPath is not null
            ? await graph.UploadFileAsync(uploadUrl, token, post.VideoPath)
            : await graph.UploadFromUrlAsync(uploadUrl, token, post.MediaUrls[0]);
        if (!upload.Ok) return PublishResult.Fail(upload.Error!);

        return await PostAsync($"{pageId}/video_stories", token,
            new() { ["upload_phase"] = "finish", ["video_id"] = MetaGraph.Text(start.Body, "video_id")! });
    }

    public async Task<ProfileInfo?> GetProfileAsync(string externalId, string token)
    {
        var fields = Uri.EscapeDataString("name,picture{url}");
        var res = await graph.SendAsync(HttpMethod.Get, $"{externalId}?fields={fields}", token);
        return res.Ok
            ? new(MetaGraph.Text(res.Body, "name") ?? externalId, null, MetaGraph.PagePicture(res.Body))
            : null;
    }

    public string AuthorizeUrl(string state)
    {
        var q = new Dictionary<string, string?>
        {
            ["client_id"] = cfg["Meta:AppId"],
            ["redirect_uri"] = cfg["Meta:RedirectUri"],
            ["state"] = state,
            ["response_type"] = "code"
        };
        var configId = cfg["Meta:ConfigId"];
        if (!string.IsNullOrEmpty(configId)) q["config_id"] = configId;
        else q["scope"] = DefaultScopes;
        return QueryHelpers.AddQueryString($"https://www.facebook.com/{graph.Version}/dialog/oauth", q);
    }

    public async Task<List<DiscoveredAccount>?> DiscoverAsync(string code)
    {
        var shortToken = await TokenAsync(new()
        {
            ["client_id"] = cfg["Meta:AppId"]!,
            ["client_secret"] = cfg["Meta:AppSecret"]!,
            ["redirect_uri"] = cfg["Meta:RedirectUri"]!,
            ["code"] = code
        });
        if (shortToken is null) return null;

        var longToken = await TokenAsync(new()
        {
            ["grant_type"] = "fb_exchange_token",
            ["client_id"] = cfg["Meta:AppId"]!,
            ["client_secret"] = cfg["Meta:AppSecret"]!,
            ["fb_exchange_token"] = shortToken
        });
        if (longToken is null) return null;

        var pages = await FindPagesAsync(longToken);
        if (pages is null) return null;

        var found = new List<DiscoveredAccount>();
        foreach (var p in pages)
        {
            var pageToken = MetaGraph.Text(p, "access_token");
            if (pageToken is null) continue;
            var pageId = MetaGraph.Text(p, "id")!;
            found.Add(new("Facebook", pageId, MetaGraph.Text(p, "name") ?? pageId, null,
                MetaGraph.PagePicture(p), null, pageToken));

            if (p.TryGetProperty("instagram_business_account", out var ig))
            {
                var igId = MetaGraph.Text(ig, "id")!;
                var username = MetaGraph.Text(ig, "username");
                found.Add(new("Instagram", igId, MetaGraph.Text(ig, "name") ?? username ?? igId, username,
                    MetaGraph.Text(ig, "profile_picture_url"), pageId, pageToken));
            }
        }
        return found;
    }

    private async Task<string?> TokenAsync(Dictionary<string, string> form)
    {
        var res = await graph.SendAsync(HttpMethod.Post, "oauth/access_token", null, form);
        return res.Ok ? MetaGraph.Text(res.Body, "access_token") : null;
    }

    private async Task<List<JsonElement>?> FindPagesAsync(string userToken)
    {
        var fields = Uri.EscapeDataString(PageFields);
        var listed = await graph.SendAsync(HttpMethod.Get, $"me/accounts?limit=50&fields={fields}", userToken);
        if (!listed.Ok) return null;

        var pages = listed.Body.GetProperty("data").EnumerateArray().ToList();
        if (pages.Count > 0) return pages;

        // Fallback: read the Page ids the person picked from the token itself
        var info = await graph.SendAsync(HttpMethod.Get,
            $"debug_token?input_token={Uri.EscapeDataString(userToken)}",
            $"{cfg["Meta:AppId"]}|{cfg["Meta:AppSecret"]}");
        if (!info.Ok || !info.Body.GetProperty("data").TryGetProperty("granular_scopes", out var scopes))
            return pages;

        var ids = new HashSet<string>();
        foreach (var s in scopes.EnumerateArray())
            if (MetaGraph.Text(s, "scope") == "pages_show_list" && s.TryGetProperty("target_ids", out var targets))
                foreach (var t in targets.EnumerateArray()) ids.Add(t.GetString()!);

        foreach (var id in ids)
        {
            var page = await graph.SendAsync(HttpMethod.Get, $"{id}?fields={fields}", userToken);
            if (page.Ok) pages.Add(page.Body);
        }
        return pages;
    }
}
