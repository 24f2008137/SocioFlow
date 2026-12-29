using System.Data;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.Channels;
using Dapper;
using MySqlConnector;

public class JobRow
{
    public string JobId { get; set; } = "";
    public string Status { get; set; } = "";
    public string? ResultJson { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? PublishAt { get; set; }
    public string? RequestJson { get; set; }
    public string? Caption { get; set; }
    public string? MediaUrl { get; set; }
    public string? MediaType { get; set; }
    public string? ThumbnailUrl { get; set; }
    public string? CreatedBy { get; set; }
}

// what the history endpoint shows for one account
public record AccountBrief(string? Name, string? Handle, string? Avatar, string? Platform);

public class DueRow
{
    public string JobId { get; set; } = "";
    public string TenantId { get; set; } = "";
    public string RequestJson { get; set; } = "";
}

public record PostJob(string JobId, string TenantId, CreatePostRequest Request);

public class PostQueue
{
    public System.Collections.Concurrent.ConcurrentDictionary<string, string> Stages { get; } = new();
    public Channel<PostJob> Jobs { get; } = Channel.CreateUnbounded<PostJob>();
}

public static class PostEndpoints
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    public static void MapPostEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api/posts").RequireAuthorization("UserOrKey");
        g.MapPost("/", Create);
        g.MapGet("/", List);
        g.MapGet("/{id}", Get);
        g.MapPost("/{id}/retry", Retry);
        g.MapDelete("/{id}", Cancel);
    }

    private static string? Tenant(ClaimsPrincipal u) =>
        u.HasClaim("role", "Owner") || u.HasClaim("role", "ApiKey") ? u.FindFirstValue("tenant_id") : null;

    private static object View(JobRow j, PostQueue? queue,
        IReadOnlyDictionary<string, AccountBrief> accounts, IReadOnlyDictionary<string, string> users) => new
    {
        stage = queue?.Stages.GetValueOrDefault(j.JobId),
        jobId = j.JobId, status = j.Status, createdAt = j.CreatedAt, publishAt = j.PublishAt,
        caption = j.Caption, mediaUrl = j.MediaUrl, mediaType = j.MediaType, thumbnailUrl = j.ThumbnailUrl,
        createdBy = j.CreatedBy is { } by && users.TryGetValue(by, out var name) ? name : null,
        accounts = JobAccounts(j, accounts),
        results = (JsonSerializer.Deserialize<List<TargetResult>>(j.ResultJson ?? "[]", Web) ?? [])
            .Select(r => new
            {
                r.AccountId, r.Platform, r.Success, r.PostId, r.Error,
                account = r.AccountId is { } id && accounts.TryGetValue(id, out var a) ? a : null
            })
    };

    // scheduled and queued jobs have no results yet, so read the accounts from the request
    private static List<AccountBrief> JobAccounts(JobRow j, IReadOnlyDictionary<string, AccountBrief> accounts)
    {
        if (string.IsNullOrWhiteSpace(j.RequestJson)) return [];
        var request = JsonSerializer.Deserialize<CreatePostRequest>(j.RequestJson, Web);
        var found = new List<AccountBrief>();
        foreach (var id in request?.Platforms?.Select(p => p.AccountId).OfType<string>().Distinct() ?? [])
            if (accounts.TryGetValue(id, out var a)) found.Add(a);
        return found;
    }

    // names, handles and avatars used by every job in one response
    private static async Task<(Dictionary<string, AccountBrief> Accounts, Dictionary<string, string> Users)> ContextAsync(
        MySqlConnection db, string tenantId)
    {
        var accounts = new Dictionary<string, AccountBrief>(StringComparer.Ordinal);
        foreach (var row in await db.QueryAsync(
            "SELECT account_id AS AccountId, display_name AS DisplayName, username AS Username, " +
            "profile_picture_url AS PictureUrl, platform AS Platform FROM social_accounts WHERE tenant_id = @tenantId",
            new { tenantId }))
            accounts[(string)row.AccountId] = new AccountBrief((string?)row.DisplayName, (string?)row.Username,
                (string?)row.PictureUrl, (string?)row.Platform);

        var users = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var row in await db.QueryAsync(
            "SELECT user_id AS UserId, full_name AS FullName FROM users WHERE tenant_id = @tenantId", new { tenantId }))
            users[(string)row.UserId] = (string)row.FullName;
        return (accounts, users);
    }

    // replies at once; the worker does the publishing
    private static async Task<IResult> Create(CreatePostRequest body, ClaimsPrincipal user,
        MySqlConnection db, PostQueue queue)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var hasMedia = body.MediaUrls is { Count: > 0 } || body.MediaIds is { Count: > 0 };
        var hasCaption = !string.IsNullOrWhiteSpace(body.Content)
            || body.Captions?.Values.Any(v => !string.IsNullOrWhiteSpace(v)) == true;
        if (!hasCaption && !hasMedia && !body.Draft) return Results.BadRequest(new { error = "EMPTY_POST" });
        if (body.Platforms is not { Count: > 0 and <= 10 }) return Results.BadRequest(new { error = "PLATFORMS_REQUIRED" });
        if ((body.MediaUrls?.Count ?? 0) + (body.MediaIds?.Count ?? 0) > 1)
            return Results.BadRequest(new { error = "ONE_FILE_ONLY" });

        var publishAt = body.PublishAt?.ToUniversalTime();
        // uploaded files are kept for 7 days, so do not schedule further ahead
        if (publishAt > DateTime.UtcNow.AddDays(6)) return Results.BadRequest(new { error = "SCHEDULE_MAX_6_DAYS" });
        return await AddAsync(db, queue, tenantId, body,
            publishAt > DateTime.UtcNow.AddMinutes(1) ? publishAt : null, user.FindFirstValue("sub"));
    }

    private static async Task<IResult> AddAsync(MySqlConnection db, PostQueue queue, string tenantId,
        CreatePostRequest body, DateTime? publishAt, string? userId)
    {
        var jobId = Guid.CreateVersion7().ToString();
        // a draft is saved as-is and never enters the queue until it is published
        var status = body.Draft ? "Draft" : publishAt is null ? "Queued" : "Scheduled";
        // caption and media are stored on the job itself, for scheduled posts too
        var captionText = !string.IsNullOrWhiteSpace(body.Content) ? body.Content
            : body.Captions?.Values.FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));
        var caption = captionText?.Trim();
        var mediaUrl = body.MediaUrls?.FirstOrDefault(u => !string.IsNullOrWhiteSpace(u));
        var mediaType = await MediaTypeAsync(db, mediaUrl, body);
        await db.ExecuteAsync("sp_job_add", new
        {
            p_job_id = jobId, p_tenant_id = tenantId, p_status = status, p_publish_at = publishAt,
            p_request = JsonSerializer.Serialize(body, Web),
            p_caption = caption, p_media_url = mediaUrl, p_media_type = mediaType, p_created_by = userId
        }, commandType: CommandType.StoredProcedure);
        if (publishAt is null && !body.Draft) await queue.Jobs.Writer.WriteAsync(new(jobId, tenantId, body));
        return Results.Json(new { jobId, status }, statusCode: 202);
    }

    private static async Task<string?> MediaTypeAsync(MySqlConnection db, string? mediaUrl, CreatePostRequest body)
    {
        if (!string.IsNullOrWhiteSpace(mediaUrl))
        {
            var path = mediaUrl.Split('?')[0].ToLowerInvariant();
            if (path.EndsWith(".mp4")) return "video/mp4";
            if (path.EndsWith(".jpg") || path.EndsWith(".jpeg")) return "image/jpeg";
            if (path.EndsWith(".png")) return "image/png";
            return null;
        }
        if (body.MediaIds is not { Count: > 0 }) return null;
        return await db.ExecuteScalarAsync<string?>(
            "SELECT content_type FROM media_files WHERE media_id = @id", new { id = body.MediaIds[0] });
    }

    // matches the platform keys the frontend uses for per-platform captions
    public static string CaptionKey(string platform) => platform.ToLowerInvariant() switch
    {
        var p when p.Contains("insta") => "instagram",
        var p when p.Contains("face") => "facebook",
        var p when p.Contains("you") || p.Contains("tube") => "youtube",
        var p when p.Contains("tik") => "tiktok",
        var p when p.Contains("linked") => "linkedin",
        var p when p == "x" || p.Contains("twitter") => "x",
        var p => p
    };

    private static Task<JobRow?> FindAsync(MySqlConnection db, string tenantId, string id) =>
        db.QuerySingleOrDefaultAsync<JobRow?>("sp_job_get",
            new { p_tenant_id = tenantId, p_job_id = id }, commandType: CommandType.StoredProcedure);

    // posts again only to the accounts that did not succeed
    private static async Task<IResult> Retry(string id, ClaimsPrincipal user, MySqlConnection db, PostQueue queue)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var row = await FindAsync(db, tenantId, id);
        if (row?.RequestJson is null) return Results.NotFound();
        // drafts retry into a real publish, the rest retry only what failed
        if (row.Status is not ("Failed" or "Partial" or "Interrupted" or "Draft"))
            return Results.Conflict(new { error = "NOTHING_TO_RETRY" });

        var done = JsonSerializer.Deserialize<List<TargetResult>>(row.ResultJson ?? "[]", Web)!
            .Where(r => r.Success).Select(r => r.AccountId).ToHashSet();
        var body = JsonSerializer.Deserialize<CreatePostRequest>(row.RequestJson, Web)!;
        var left = body.Platforms!.Where(t => !done.Contains(t.AccountId)).ToList();
        return await AddAsync(db, queue, tenantId,
            body with { Platforms = left, PublishAt = null, Draft = false }, null,
            user.FindFirstValue("sub"));
    }

    private static async Task<IResult> Cancel(string id, ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var n = await db.ExecuteScalarAsync<int>("sp_job_cancel",
            new { p_tenant_id = tenantId, p_job_id = id }, commandType: CommandType.StoredProcedure);
        return n > 0 ? Results.NoContent() : Results.NotFound();
    }

    private static async Task<IResult> List(ClaimsPrincipal user, MySqlConnection db)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var rows = await db.QueryAsync<JobRow>("sp_job_list", new { p_tenant_id = tenantId },
            commandType: CommandType.StoredProcedure);
        var (accounts, users) = await ContextAsync(db, tenantId);
        return Results.Ok(rows.Select(r => View(r, null, accounts, users)));
    }

    private static async Task<IResult> Get(string id, ClaimsPrincipal user, MySqlConnection db, PostQueue queue)
    {
        var tenantId = Tenant(user);
        if (tenantId is null) return Results.StatusCode(403);
        var row = await FindAsync(db, tenantId, id);
        if (row is null) return Results.NotFound();
        var (accounts, users) = await ContextAsync(db, tenantId);
        return Results.Ok(View(row, queue, accounts, users));
    }
}

public class PostWorker(PostQueue queue, IServiceScopeFactory scopes) : BackgroundService
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        ClearOldFiles();
        // never retry by itself after a restart: that could post twice
        using (var scope = scopes.CreateScope())
            await scope.ServiceProvider.GetRequiredService<MySqlConnection>()
                .ExecuteAsync("sp_job_fail_unfinished", commandType: CommandType.StoredProcedure);
        // two jobs at a time, so one large video does not block everyone
        await Task.WhenAll(ConsumeAsync(stop), ConsumeAsync(stop), ScheduleAsync(stop));
    }

    // every 30 seconds, move due posts into the queue
    private async Task ScheduleAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30));
        while (await timer.WaitForNextTickAsync(stop))
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<MySqlConnection>();
                var due = await db.QueryAsync<DueRow>("sp_job_due", commandType: CommandType.StoredProcedure);
                foreach (var row in due)
                {
                    var claimed = await db.ExecuteScalarAsync<int>("sp_job_claim", new { p_job_id = row.JobId },
                        commandType: CommandType.StoredProcedure);
                    if (claimed == 1)
                        await queue.Jobs.Writer.WriteAsync(new(row.JobId, row.TenantId,
                            JsonSerializer.Deserialize<CreatePostRequest>(row.RequestJson, Web)!), stop);
                }
            }
            catch (MySqlException ex) { Console.WriteLine($"Scheduler: {ex.Message}"); }
        }
    }

    private async Task ConsumeAsync(CancellationToken stop)
    {
        await foreach (var job in queue.Jobs.Reader.ReadAllAsync(stop))
        {
            using var scope = scopes.CreateScope();
            var services = scope.ServiceProvider;
            var db = services.GetRequiredService<MySqlConnection>();
            var results = new List<TargetResult>();
            Task Save(string status) => db.ExecuteAsync("sp_job_update", new
            {
                p_job_id = job.JobId, p_status = status, p_result = JsonSerializer.Serialize(results, Web)
            }, commandType: CommandType.StoredProcedure);

            try
            {
                var started = await db.ExecuteScalarAsync<int>("sp_job_start", new { p_job_id = job.JobId },
                    commandType: CommandType.StoredProcedure);
                if (started == 0) { queue.Stages.TryRemove(job.JobId, out _); continue; } // cancelled while waiting

                await PublishAsync(services, db, job, results, () => Save("Running"),
                    stage => queue.Stages[job.JobId] = stage);
                var ok = results.Count(r => r.Success);
                await Save(ok == results.Count ? "Done" : ok > 0 ? "Partial" : "Failed");
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Job {job.JobId} failed: {ex.GetType().Name}: {ex.Message}");
                results.Add(new(null, null, false, null, $"Publishing stopped: {ex.Message}"));
                try { await Save("Failed"); } catch (MySqlException) { }
            }
            queue.Stages.TryRemove(job.JobId, out _);
        }
    }

    private static async Task PublishAsync(IServiceProvider services, MySqlConnection db, PostJob job,
        List<TargetResult> results, Func<Task> progress, Action<string> stage)
    {
        var body = job.Request;
        var store = services.GetRequiredService<IMediaStore>();
        var prot = services.GetRequiredService<TokenProtector>();
        var providers = services.GetServices<ISocialProvider>().ToList();
        var urls = new List<string>(body.MediaUrls ?? []);
        string? videoPath = null, problem = null;
        // one prepared photo link and one prepared video per shape: a single job can go
        // out as a Story on one account and a Feed post on another
        string? feedLink = null, storyLink = null;
        string? feedPrep = null, storyPrep = null, feedPrepProblem = null, storyPrepProblem = null;

        var targets = body.Platforms!.DistinctBy(t => t.AccountId).ToList();
        bool IsStory(PostTarget t) => t.Options?.Type == "story"
            || (t.Options?.Type is null && body.Story);
        var anyStory = targets.Any(IsStory);
        var anyFeed = targets.Any(t => !IsStory(t));

        stage("Preparing your media");
        var mediaIds = new List<string>(body.MediaIds ?? []);
        // a Drive share link is a web page, so fetch the real file first
        foreach (var link in urls.ToList())
        {
            if (DriveImport.FileId(link) is not { } driveId) continue;
            urls.Remove(link);
            var (imported, error) = await DriveImport.RunAsync(
                services.GetRequiredService<IHttpClientFactory>(), store, db, job.TenantId, driveId);
            if (imported is null) problem = error;
            else mediaIds.Add(imported);
        }

        foreach (var mediaId in mediaIds)
        {
            var media = await MediaEndpoints.FindAsync(db, mediaId);
            if (media is null || media.TenantId != job.TenantId) { problem = "Uploaded file not found."; break; }
            if (media.ContentType == "video/mp4")
            {
                videoPath = await MediaEndpoints.LocalPathAsync(store, media);
                if (videoPath is null) problem = "Uploaded file not found.";
            }
            else
            {
                // photos still use a public link; prepare the shape each target needs
                var links = services.GetRequiredService<MediaLinks>();
                var original = await MediaEndpoints.LocalPathAsync(store, media);
                if (original is null) { problem = "Uploaded file not found."; break; }

                if (anyFeed)
                {
                    (var ready, var imgProblem) = await VideoPrep.ImageAsync(original, false);
                    if (imgProblem is not null) { problem = imgProblem; break; }
                    try
                    {
                        var link = ready == original ? links.Create(media) : links.CreateFor(Path.GetFileName(ready));
                        (problem, _) = await MediaEndpoints.CheckLinkAsync(
                            services.GetRequiredService<IHttpClientFactory>(), link);
                        if (problem is not null) break;
                        feedLink = link;
                    }
                    catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException)
                    {
                        problem = "Media link tunnel is not ready (" + ex.Message + "). Set Media:PublicBaseUrl or wait for TUNNEL READY, then retry.";
                        break;
                    }
                }
                if (anyStory)
                {
                    (var readyS, var storyProblem) = await VideoPrep.ImageAsync(original, true);
                    if (storyProblem is not null) { problem = storyProblem; break; }
                    try
                    {
                        var link = readyS == original ? links.Create(media) : links.CreateFor(Path.GetFileName(readyS));
                        (problem, _) = await MediaEndpoints.CheckLinkAsync(
                            services.GetRequiredService<IHttpClientFactory>(), link);
                        if (problem is not null) break;
                        storyLink = link;
                    }
                    catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException)
                    {
                        problem = "Media link tunnel is not ready (" + ex.Message + "). Set Media:PublicBaseUrl or wait for TUNNEL READY, then retry.";
                        break;
                    }
                }
            }
        }

        foreach (var target in targets)
        {
            var row = target.AccountId is null ? null
                : await SocialEndpoints.FindAccount(db, job.TenantId, target.AccountId);
            var provider = providers.FirstOrDefault(p =>
                string.Equals(p.Platform, row?.Platform, StringComparison.OrdinalIgnoreCase));
            PublishResult result;

            if (problem is not null) result = PublishResult.Fail(problem);
            else if (row is null || provider is null) result = PublishResult.Fail("Account not found.");
            else
            {
                stage($"Publishing to {row.Platform}. Videos can take several minutes.");
                try
                {
                    var opts = target.Options;
                    var isStory = IsStory(target);
                    var type = opts?.Type is "feed" or "story" or "reel" or "video" or "short"
                        ? opts!.Type : null;

                    // per-account caption: the account id wins over the platform-wide one
                    var text = body.Content?.Trim() ?? "";
                    if (body.Captions is not null)
                    {
                        if (target.AccountId is not null
                            && body.Captions.TryGetValue(target.AccountId, out var own)
                            && !string.IsNullOrWhiteSpace(own)) text = own.Trim();
                        else if (body.Captions.TryGetValue(PostEndpoints.CaptionKey(row.Platform), out var shared)
                            && !string.IsNullOrWhiteSpace(shared)) text = shared.Trim();
                    }

                    // YouTube takes the original; Facebook and Instagram need the shape that fits
                    var send = new PostContent(text,
                        (isStory ? storyLink : feedLink) is string prepared
                            ? [prepared] : urls,
                        isStory, videoPath)
                    {
                        Title = string.IsNullOrWhiteSpace(opts?.Title) ? body.Title : opts!.Title,
                        Privacy = string.IsNullOrWhiteSpace(opts?.Privacy) ? body.Privacy : opts!.Privacy,
                        MadeForKids = body.MadeForKids,
                        Type = type,
                        FirstComment = string.IsNullOrWhiteSpace(opts?.FirstComment) ? null : opts!.FirstComment.Trim(),
                        Collaborators = opts?.Collaborators?
                            .Where(c => !string.IsNullOrWhiteSpace(c)).Select(c => c.Trim())
                            .Take(3).ToList(),
                        AiLabel = opts?.AiLabel == true
                    };

                    string? prepError = null;
                    if (row.Platform != "YouTube" && videoPath is not null)
                    {
                        if (isStory)
                        {
                            if (storyPrep is null && storyPrepProblem is null)
                                (storyPrep, storyPrepProblem) = await VideoPrep.RunAsync(videoPath, true);
                            send = send with { VideoPath = storyPrep };
                            prepError = storyPrepProblem;
                        }
                        else
                        {
                            if (feedPrep is null && feedPrepProblem is null)
                                (feedPrep, feedPrepProblem) = await VideoPrep.RunAsync(videoPath, false);
                            send = send with { VideoPath = feedPrep };
                            prepError = feedPrepProblem;
                        }
                    }

                    result = prepError is not null
                        ? PublishResult.Fail(prepError)
                        : await provider.PublishAsync(row.ExternalId,
                            SocialEndpoints.Open(prot, job.TenantId, row), send);
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"Publish failed: {ex.GetType().Name}: {ex.Message}");
                    result = PublishResult.Fail($"{ex.GetType().Name}. Check the account before retrying.");
                }
            }
            results.Add(new(target.AccountId, row?.Platform, result.Success, result.PostId, result.Error));
            await progress();
        }
    }

    private static void ClearOldFiles()
    {
        if (!Directory.Exists(MediaEndpoints.CacheDir)) return;
        foreach (var file in Directory.GetFiles(MediaEndpoints.CacheDir))
            if (File.GetLastWriteTimeUtc(file) < DateTime.UtcNow.AddDays(-1)) File.Delete(file);
    }
}
