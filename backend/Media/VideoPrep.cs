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
        int width = 0, height = 0;
        foreach (var s in doc.RootElement.GetProperty("streams").EnumerateArray())
        {
            var type = s.GetProperty("codec_type").GetString();
            if (type == "audio") audio ??= s.GetProperty("codec_name").GetString();
            if (type != "video" || codec is not null) continue;
            codec = s.GetProperty("codec_name").GetString();
            pixels = s.TryGetProperty("pix_fmt", out var p) ? p.GetString() : null;
            width = s.GetProperty("width").GetInt32();
            height = s.GetProperty("height").GetInt32();
        }
        var size = new FileInfo(input).Length;
        if (codec == "h264" && pixels == "yuv420p" && audio is null or "aac" && width <= 1920 &&
            size <= limit && size * 8 / seconds <= 12_000_000 && (!story || width * 16 == height * 9)) return (input, null);

        // keep the result under the size limit, and never above 10 Mbps
        var rate = (int)Math.Min(8_000, limit * 8 * 0.9 / seconds / 1000 - 128);
        var output = $"{input}.{(story ? "story" : "feed")}.mp4";
        var part = $"{input}.{Guid.NewGuid():N}.mp4";
        Console.WriteLine($"Preparing video: {size / 1048576} MB, {seconds:0} s");
        var (done, _) = await ExecAsync("ffmpeg", "-y", "-v", "error", "-i", input,
            "-filter_complex", story ? StoryFit + ",fps=30[v]" : "[0:v]scale=w='if(gt(iw,ih),min(1920,iw),min(1080,iw))':h=-2,fps=30[v]",
            "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "fast", "-crf", "21",
            "-maxrate", $"{rate}k", "-bufsize", $"{rate * 2}k", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-movflags", "+faststart", "-ac", "2", part);
        if (!done) { File.Delete(part); return (input, "Could not convert the video."); }
        File.Move(part, output, overwrite: true);
        return (output, null);
    }

    // whole picture in the middle of a 9:16 frame, over a blurred copy of itself
    private const string StoryFit =
        "[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30:5[bg];" +
        "[b]scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];" +
        "[bg][fg]overlay=(W-w)/2:(H-h)/2";

    // fits photos into shapes Instagram accepts, and under 4 MB
    public static async Task<(string Path, string? Error)> ImageAsync(string input, bool story)
    {
        var (ok, json) = await ExecAsync("ffprobe", "-v", "error", "-print_format", "json", "-show_streams", input);
        if (!ok) return (input, "Could not read the image. Check that FFmpeg is installed.");
        using var doc = JsonDocument.Parse(json);
        var s = doc.RootElement.GetProperty("streams")[0];
        double w = s.GetProperty("width").GetInt32(), h = s.GetProperty("height").GetInt32();
        var tooTall = w / h < 0.8;
        var tooWide = w / h > 1.91;
        if (!story && !tooTall && !tooWide && w <= 1440 && new FileInfo(input).Length <= 4 * 1024 * 1024)
            return (input, null);

        var filter = story ? StoryFit
            : tooTall ? "[0:v]scale=-2:1350,pad=1080:1350:(ow-iw)/2:0:white"
            : tooWide ? "[0:v]scale=1440:-2,pad=1440:754:0:(oh-ih)/2:white"
            : "[0:v]scale='min(1440,iw)':-2";
        // "_" tells the media route to serve this local copy
        var output = input + (story ? "_story" : "_feed");
        var (done, _) = await ExecAsync("ffmpeg", "-y", "-v", "error", "-i", input,
            "-filter_complex", filter + "[v]", "-map", "[v]", "-frames:v", "1", "-q:v", "3",
            "-f", "image2", "-c:v", "mjpeg", "-update", "1", output);
        return done ? (output, null) : (input, "Could not prepare the image.");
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
            using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(60));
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
