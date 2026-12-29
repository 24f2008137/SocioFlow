using System.ComponentModel;
using System.Diagnostics;
using System.Net;
using System.Text.RegularExpressions;

// Development only. If Media:PublicBaseUrl is configured, uses that external tunnel and never touches cloudflared.
public class DevTunnel(IConfiguration cfg) : IHostedService
{
    public static string? Url { get; private set; }

    private static readonly Regex UrlRegex =
        new(@"https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com", RegexOptions.Compiled);

    // cloudflared exposes the quick-tunnel hostname on its local metrics endpoint
    private static readonly Regex MetricsHostnameRegex =
        new(@"userHostname=""(https://[a-z0-9.-]+\.trycloudflare\.com)""", RegexOptions.Compiled);

    private readonly HttpClient _probeHttp = new(new SocketsHttpHandler
    {
        ConnectTimeout = TimeSpan.FromSeconds(10),
        PooledConnectionLifetime = TimeSpan.FromSeconds(30)
    })
    { Timeout = TimeSpan.FromSeconds(12) };

    private CancellationTokenSource? _stopCts;
    private Task? _loop;
    private Process? _process; // only the cloudflared started by this class, never external ones

    public Task StartAsync(CancellationToken cancellationToken)
    {
        var external = cfg["Media:PublicBaseUrl"]?.Trim();
        if (!string.IsNullOrWhiteSpace(external))
        {
            Url = null; // MediaLinks falls back to cfg["Media:PublicBaseUrl"]
            Console.WriteLine($"TUNNEL: using Media:PublicBaseUrl (external tunnel, app will not start or kill cloudflared): {external}");
            return Task.CompletedTask;
        }

        _stopCts = new CancellationTokenSource();
        _loop = Task.Run(() => RunSelfManagedAsync(_stopCts.Token));
        return Task.CompletedTask;
    }

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        if (_stopCts is not null)
        {
            await _stopCts.CancelAsync();
            KillProcess(_process);
            if (_loop is not null)
            {
                try { await _loop.WaitAsync(TimeSpan.FromSeconds(5)); } catch { }
            }
        }
        _probeHttp.Dispose();
    }

    private async Task RunSelfManagedAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try
            {
                // Prefer a cloudflared quick tunnel that is already running for this origin.
                var existing = await FindExistingTunnelAsync(stop);
                if (existing is not null && await ProbeAsync(existing, stop))
                {
                    Url = existing;
                    Console.WriteLine($"TUNNEL READY (existing cloudflared): {Url}");
                    await MonitorAsync(existing, external: true, stop);
                    if (Url == existing) Url = null;
                    continue;
                }

                KillProcess(_process);
                Url = null;
                var candidate = await StartOneTunnelAsync(stop);
                if (candidate is null)
                {
                    await Task.Delay(TimeSpan.FromSeconds(5), stop);
                    continue;
                }

                // Publish the URL as soon as cloudflared prints it: Cloudflare DNS can take minutes,
                // and posts must not fail with "the tunnel is not ready" during that window.
                Url = candidate;
                Console.WriteLine($"TUNNEL: candidate {candidate} (links available; waiting for public DNS + HTTP)");

                var deadline = DateTime.UtcNow.AddMinutes(12);
                var startedAt = DateTime.UtcNow;
                var lastLog = DateTime.UtcNow;
                var verified = false;

                while (DateTime.UtcNow < deadline && !stop.IsCancellationRequested)
                {
                    if (_process is null || _process.HasExited) break;

                    if (await ProbeAsync(candidate, stop))
                    {
                        Console.WriteLine($"TUNNEL READY: {Url}");
                        verified = true;
                        break;
                    }

                    if ((DateTime.UtcNow - lastLog).TotalSeconds >= 60)
                    {
                        var mins = (int)(DateTime.UtcNow - startedAt).TotalMinutes;
                        Console.WriteLine($"TUNNEL: still waiting for Cloudflare DNS on {candidate} ({mins} min elapsed)...");
                        lastLog = DateTime.UtcNow;
                    }

                    await Task.Delay(TimeSpan.FromSeconds(20), stop);
                }

                if (!verified)
                {
                    Console.WriteLine($"TUNNEL: {candidate} still unreachable after 12 minutes. Starting a fresh tunnel...");
                    if (Url == candidate) Url = null;
                    KillProcess(_process);
                    continue;
                }

                await MonitorAsync(candidate, external: false, stop);
                if (Url == candidate) Url = null;
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"TUNNEL ERROR: {ex.GetType().Name}: {ex.Message}");
                Url = null;
                KillProcess(_process);
                try { await Task.Delay(TimeSpan.FromSeconds(5), stop); }
                catch (OperationCanceledException) { break; }
            }
        }
    }

    private async Task<string?> FindExistingTunnelAsync(CancellationToken stop)
    {
        // cloudflared assigns metrics ports sequentially starting at 20241
        for (var port = 20241; port <= 20260; port++)
        {
            try
            {
                using var res = await _probeHttp.GetAsync($"http://127.0.0.1:{port}/metrics", stop);
                if (!res.IsSuccessStatusCode) continue;
                var match = MetricsHostnameRegex.Match(await res.Content.ReadAsStringAsync(stop));
                if (match.Success) return match.Groups[1].Value;
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested)
            {
                throw;
            }
            catch
            {
                // no cloudflared on this port
            }
        }
        return null;
    }

    private async Task MonitorAsync(string candidate, bool external, CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            await Task.Delay(TimeSpan.FromSeconds(60), stop);
            if (!external && (_process is null || _process.HasExited))
            {
                Console.WriteLine("TUNNEL: cloudflared exited. Starting a new tunnel...");
                return;
            }
            if (!await ProbeAsync(candidate, stop))
            {
                await Task.Delay(TimeSpan.FromSeconds(10), stop);
                if (!await ProbeAsync(candidate, stop))
                {
                    Console.WriteLine($"TUNNEL: {candidate} stopped responding publicly. Replacing it...");
                    return;
                }
            }
        }
    }

    private async Task<string?> StartOneTunnelAsync(CancellationToken stop)
    {
        var target = cfg["DevTunnel:Target"] ?? "https://localhost:7034";
        var info = new ProcessStartInfo("cloudflared", $"tunnel --url {target} --no-tls-verify")
        {
            RedirectStandardError = true,
            RedirectStandardOutput = true,
            UseShellExecute = false,
            CreateNoWindow = true
        };

        var tcs = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        var proc = new Process { StartInfo = info, EnableRaisingEvents = true };
        proc.ErrorDataReceived += (_, e) => OnLog(e.Data, tcs);
        proc.OutputDataReceived += (_, e) => OnLog(e.Data, tcs);

        try { proc.Start(); }
        catch (Win32Exception)
        {
            Console.WriteLine("TUNNEL: cloudflared not found. Restart Visual Studio after installing it.");
            proc.Dispose();
            return null;
        }

        _process = proc;
        proc.BeginErrorReadLine();
        proc.BeginOutputReadLine();

        var winner = await Task.WhenAny(tcs.Task, Task.Delay(TimeSpan.FromSeconds(30), stop));
        if (winner != tcs.Task)
        {
            Console.WriteLine("TUNNEL: cloudflared gave no URL within 30s.");
            KillProcess(proc);
            return null;
        }
        return await tcs.Task;
    }

    private static void OnLog(string? line, TaskCompletionSource<string> tcs)
    {
        if (string.IsNullOrEmpty(line)) return;
        var match = UrlRegex.Match(line);
        if (match.Success) tcs.TrySetResult(match.Value);
        else if (line.Contains(" ERR ") || line.Contains("Registered tunnel connection"))
            Console.WriteLine($"TUNNEL: {line}");
    }

    private async Task<bool> ProbeAsync(string baseUrl, CancellationToken stop)
    {
        try
        {
            var host = new Uri(baseUrl).Host;
            var ips = await Dns.GetHostAddressesAsync(host, stop);
            if (ips.Length == 0) return false;

            using var res = await _probeHttp.GetAsync(
                $"{baseUrl}/media/tunnel-probe.jpg?exp=1&sig=0", stop);
            if (res.StatusCode != HttpStatusCode.NotFound) return false;

            return res.Headers.Contains("x-content-type-options")
                   || res.Content.Headers.Contains("x-content-type-options");
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested)
        {
            throw;
        }
        catch
        {
            return false;
        }
    }

    private static void KillProcess(Process? p)
    {
        if (p is null) return;
        try
        {
            if (!p.HasExited)
            {
                p.Kill(entireProcessTree: true);
                p.WaitForExit(5000);
            }
        }
        catch { }
        try { p.Dispose(); } catch { }
    }
}