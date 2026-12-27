using System.Diagnostics;
using System.Globalization;
using System.Text.Json;

// Converts a video with FFmpeg only when Meta is likely to refuse it
public static class VideoPrep
{
    public static async Task<(string Path, string? Error)> RunAsync(string input, bool story)
    {
        var limit = (story ? 100 : 300) * 1024L * 1024;
        var (ok, json) = await ExecAsync("ffprobe", "-v", "error", "-print_format", "json",
            "-show_format", "-show_streams", input);
        if (!ok) return (input, "Could not read the video. Check that FFmpeg is installed and the file plays.");

        using var doc = JsonDocument.Parse(json);
        var seconds = double.Parse(doc.RootElement.GetProperty("format").GetProperty("duration").GetString()!,
            CultureInfo.InvariantCulture);
        if (story && seconds > 60) return (input, "Story videos must be 60 seconds or shorter.");
        if (seconds > 900) return (input, "Videos must be 15 minutes or shorter.");

        string? codec = null, pixels = null, audio = null;
        var width = 0;
        foreach (var s in doc.RootElement.GetProperty("streams").EnumerateArray())
        {
            var type = s.GetProperty("codec_type").GetString();
            if (type == "audio") audio ??= s.GetProperty("codec_name").GetString();
            if (type != "video" || codec is not null) continue;
            codec = s.GetProperty("codec_name").GetString();
            pixels = s.TryGetProperty("pix_fmt", out var p) ? p.GetString() : null;
            width = s.GetProperty("width").GetInt32();
        }
        var size = new FileInfo(input).Length;
        if (codec == "h264" && pixels == "yuv420p" && audio is null or "aac" && width <= 1920 &&
            size <= limit && size * 8 / seconds <= 12_000_000) return (input, null);

        // keep the result under the size limit, and never above 10 Mbps
        var rate = (int)Math.Min(10_000, limit * 8 * 0.9 / seconds / 1000 - 128);
        var output = $"{input}.{(story ? "story" : "feed")}.mp4";
        var part = $"{input}.{Guid.NewGuid():N}.mp4";
        Console.WriteLine($"Preparing video: {size / 1048576} MB, {seconds:0} s");
        var (done, _) = await ExecAsync("ffmpeg", "-y", "-v", "error", "-i", input,
            "-vf", "scale='min(1080,iw)':-2,fps=30", "-c:v", "libx264", "-preset", "fast", "-crf", "21",
            "-maxrate", $"{rate}k", "-bufsize", $"{rate * 2}k", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-movflags", "+faststart", part);
        if (!done) { File.Delete(part); return (input, "Could not convert the video."); }
        File.Move(part, output, overwrite: true);
        return (output, null);
    }

    private static async Task<(bool Ok, string Output)> ExecAsync(string program, params string[] args)
    {
        var info = new ProcessStartInfo(program)
        {
            RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false
        };
        foreach (var a in args) info.ArgumentList.Add(a);
        try
        {
            using var process = Process.Start(info)!;
            var output = process.StandardOutput.ReadToEndAsync();
            var errors = process.StandardError.ReadToEndAsync();
            using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(20));
            try { await process.WaitForExitAsync(limit.Token); }
            catch (OperationCanceledException) { process.Kill(true); return (false, ""); }
            if (process.ExitCode != 0) Console.WriteLine($"{program}: {await errors}");
            return (process.ExitCode == 0, await output);
        }
        catch (System.ComponentModel.Win32Exception)
        {
            Console.WriteLine($"{program} not found. Restart Visual Studio after installing FFmpeg.");
            return (false, "");
        }
    }
}
