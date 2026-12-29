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
            if (post.Type == "reel" && !post.IsVideo) return PublishResult.Fail("Reels need a video.");
            form["caption"] = post.Text;
            if (post.IsVideo) form["media_type"] = "REELS";
            // co-authored posts (up to 3 collaborators) and the AI-generated label
            if (post.Collaborators is { Count: > 0 })
                form["collaborators"] = string.Join(",", post.Collaborators);
            if (post.AiLabel) form["ai_label"] = "true";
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
            ? await FirstCommentAsync(graph, MetaGraph.Text(published.Body, "id")!, token, post)
            : PublishResult.Fail(published.Error!);
    }

    // the post is already live, so a refused comment never fails it
    private static async Task<PublishResult> FirstCommentAsync(MetaGraph graph, string mediaId,
        string token, PostContent post)
    {
        if (!string.IsNullOrWhiteSpace(post.FirstComment))
        {
            var comment = await graph.SendAsync(HttpMethod.Post, $"{mediaId}/comments", token,
                new() { ["message"] = post.FirstComment });
            if (!comment.Ok) Console.WriteLine($"Instagram first comment failed: {comment.Error}");
        }
        return PublishResult.Ok(mediaId);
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
