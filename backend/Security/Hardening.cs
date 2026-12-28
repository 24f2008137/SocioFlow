using System.Threading.RateLimiting;

public static class Hardening
{
    public static void AddHardening(this WebApplicationBuilder builder)
    {
        // long timeout for Drive and YouTube transfers
        builder.Services.AddHttpClient("drive", c => c.Timeout = TimeSpan.FromHours(1));
        builder.Services.AddHostedService<CacheSweeper>();

        builder.Services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = 429;
            o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(http =>
            {
                var path = http.Request.Path.Value?.ToLowerInvariant().TrimEnd('/') ?? "";
                var post = HttpMethods.IsPost(http.Request.Method);
                var (group, perMinute) = path switch
                {
                    "/api/auth/login" or "/api/auth/login/2fa" or "/api/auth/register"
                        or "/api/auth/forgot-password" or "/api/auth/reset-password"
                        or "/api/auth/verify-email" or "/api/auth/resend-verification" => ("signin", 15),
                    "/api/auth/2fa/setup" or "/api/auth/2fa/enable" or "/api/auth/2fa/disable"
                        or "/api/auth/change-password" => ("twofa", 20),
                    "/api/media" or "/api/posts" or "/api/keys" when post => ("write", 30),
                    _ => ("", 0)
                };
                var ip = http.Connection.RemoteIpAddress?.ToString() ?? "unknown";
                if (perMinute == 0) return RateLimitPartition.GetNoLimiter("");
                return RateLimitPartition.GetFixedWindowLimiter($"{group}|{ip}", _ =>
                    new FixedWindowRateLimiterOptions { PermitLimit = perMinute, Window = TimeSpan.FromMinutes(1) });
            });
        });
    }

    // call right after builder.Build()
    public static void UseHardening(this WebApplication app)
    {
        app.Use(async (http, next) =>
        {
            var host = http.Request.Host.Host;
            var local = host is "" or "localhost" or "127.0.0.1";

            // through the development tunnel, only the signed media links are reachable
            if (app.Environment.IsDevelopment() && !local && !http.Request.Path.StartsWithSegments("/media"))
            {
                http.Response.StatusCode = 404;
                return;
            }

            var headers = http.Response.Headers;
            headers.XContentTypeOptions = "nosniff";
            headers.XFrameOptions = "DENY";
            headers["Referrer-Policy"] = "no-referrer";

            // never list database tables to visitors
            if (http.Request.Path.StartsWithSegments("/health/db"))
            {
                await http.Response.WriteAsJsonAsync(new { ok = true });
                return;
            }
            await next();
        });
        app.UseRateLimiter();
    }
}

// removes local video copies older than a day, every hour
public class CacheSweeper : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        while (await timer.WaitForNextTickAsync(stop))
        {
            if (!Directory.Exists(MediaEndpoints.CacheDir)) continue;
            foreach (var file in Directory.GetFiles(MediaEndpoints.CacheDir))
            {
                try
                {
                    if (File.GetLastWriteTimeUtc(file) < DateTime.UtcNow.AddDays(-1)) File.Delete(file);
                }
                catch (IOException) { } // in use: try again next hour
            }
        }
    }
}