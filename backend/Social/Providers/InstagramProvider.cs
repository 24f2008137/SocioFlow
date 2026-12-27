public class InstagramProvider(MetaGraph graph) : ISocialProvider
{
    public string Platform => "Instagram";

    public async Task<PublishResult> PublishAsync(string externalId, string token, PostContent post)
    {
        if (post.MediaCount != 1) return PublishResult.Fail("Instagram needs exactly one photo or video.");

        var form = new Dictionary<string, string>();
        // a normal video post on Instagram is published as a Reel
        if (post.Story) form["media_type"] = "STORIES";
        else
        {
            form["caption"] = post.Text;
            if (post.IsVideo) form["media_type"] = "REELS";
        }
        if (post.VideoPath is not null) form["upload_type"] = "resumable";
        else form[post.IsVideo ? "video_url" : "image_url"] = post.MediaUrls[0];

        var created = await graph.SendAsync(HttpMethod.Post, $"{externalId}/media", token, form);
        if (!created.Ok) return PublishResult.Fail(created.Error!);
        var containerId = MetaGraph.Text(created.Body, "id")!;

        if (post.VideoPath is not null)
        {
            var upload = await graph.UploadFileAsync(MetaGraph.Text(created.Body, "uri")!, token, post.VideoPath);
            if (!upload.Ok) return PublishResult.Fail(upload.Error!);
        }

        // wait until Instagram has processed the image
        var status = "";
        for (var i = 0; i < 200 && status != "FINISHED"; i++)
        {
            if (i > 0) await Task.Delay(3000);
            var check = await graph.SendAsync(HttpMethod.Get, $"{containerId}?fields=status_code,status", token);
            if (!check.Ok) return PublishResult.Fail(check.Error!);
            status = MetaGraph.Text(check.Body, "status_code") ?? "";
            if (status == "ERROR")
                return PublishResult.Fail($"Instagram could not process the file. {MetaGraph.Text(check.Body, "status")}");
        }
        if (status != "FINISHED") return PublishResult.Fail("Instagram is still processing the file. Try again.");

        var published = new GraphResponse(false, default, "Instagram publish failed.");
        for (var i = 0; i < 5; i++)
        {
            published = await graph.SendAsync(HttpMethod.Post, $"{externalId}/media_publish", token,
                new() { ["creation_id"] = containerId });
            if (published.Ok || published.Error?.Contains("Media ID is not available") != true) break;
            await Task.Delay(3000);
        }
        return published.Ok
            ? PublishResult.Ok(MetaGraph.Text(published.Body, "id")!)
            : PublishResult.Fail(published.Error!);
    }

    public async Task<ProfileInfo?> GetProfileAsync(string externalId, string token)
    {
        var res = await graph.SendAsync(HttpMethod.Get,
            $"{externalId}?fields=username,name,profile_picture_url", token);
        if (!res.Ok) return null;
        var username = MetaGraph.Text(res.Body, "username");
        return new(MetaGraph.Text(res.Body, "name") ?? username ?? externalId, username,
            MetaGraph.Text(res.Body, "profile_picture_url"));
    }
}
