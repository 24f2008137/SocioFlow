// VideoPath is a file on this server; it is sent to Meta directly, without a public link
public record PostContent(string Text, IReadOnlyList<string> MediaUrls, bool Story = false, string? VideoPath = null)
{
    public bool IsVideo => VideoPath is not null || (MediaUrls.Count == 1 &&
        MediaUrls[0].Split('?')[0].EndsWith(".mp4", StringComparison.OrdinalIgnoreCase));
    // used by YouTube only
    public string? Title { get; init; }
    public string? Privacy { get; init; }
    public bool MadeForKids { get; init; }
    // per-account settings from the composer
    public string? Type { get; init; }              // feed | story | reel | video | short
    public string? FirstComment { get; init; }
    public IReadOnlyList<string>? Collaborators { get; init; }
    public bool AiLabel { get; init; }
    public int MediaCount => MediaUrls.Count + (VideoPath is null ? 0 : 1);
}
public record PublishResult(bool Success, string? PostId, string? Error)
{
    public static PublishResult Ok(string id) => new(true, id, null);
    public static PublishResult Fail(string error) => new(false, null, error);
}
public record ProfileInfo(string DisplayName, string? Username, string? PictureUrl);
public record DiscoveredAccount(string Platform, string ExternalId, string DisplayName, string? Username,
    string? PictureUrl, string? ParentExternalId, string Token);

// One of these per app
public interface ISocialProvider
{
    string Platform { get; }
    Task<PublishResult> PublishAsync(string externalId, string token, PostContent post);
    Task<ProfileInfo?> GetProfileAsync(string externalId, string token);
}

// Only for apps that have their own login screen
public interface IConnectProvider
{
    string Platform { get; }
    string AuthorizeUrl(string state);
    // returns null if the app refused the code
    Task<List<DiscoveredAccount>?> DiscoverAsync(string code);
}
