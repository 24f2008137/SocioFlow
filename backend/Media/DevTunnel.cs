using System.Diagnostics;
using System.Text.RegularExpressions;

// Development only: runs cloudflared with the backend and remembers its address
public class DevTunnel(IConfiguration cfg) : IHostedService
{
    public static string? Url { get; private set; }
    private Process? _process;

    public Task StartAsync(CancellationToken cancellationToken)
    {
        // stopping the debugger can leave an old tunnel running
        foreach (var old in Process.GetProcessesByName("cloudflared"))
        {
            try { old.Kill(); } catch (Exception) { }
        }

        var target = cfg["DevTunnel:Target"] ?? "https://localhost:7034";
        var info = new ProcessStartInfo("cloudflared", $"tunnel --url {target} --no-tls-verify")
        {
            RedirectStandardError = true, // cloudflared writes its log here
            UseShellExecute = false,
            CreateNoWindow = true
        };

        try { _process = Process.Start(info); }
        catch (System.ComponentModel.Win32Exception)
        {
            Console.WriteLine("TUNNEL: cloudflared not found. Restart Visual Studio after installing it.");
            return Task.CompletedTask;
        }

        _process!.ErrorDataReceived += (_, e) =>
        {
            if (e.Data is null) return;
            var match = Regex.Match(e.Data, @"https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com");
            if (match.Success)
            {
                Url = match.Value;
                Console.WriteLine($"TUNNEL READY: {Url}");
            }
            else if (e.Data.Contains(" ERR ")) Console.WriteLine($"TUNNEL: {e.Data}");
        };
        _process.BeginErrorReadLine();
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        if (_process is { HasExited: false }) _process.Kill(entireProcessTree: true);
        return Task.CompletedTask;
    }
}
