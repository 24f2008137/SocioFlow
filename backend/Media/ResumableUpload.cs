using System.Buffers;
using System.Net;
using System.Net.Http.Headers;

public static class ResumableUpload
{
    private const int ChunkSize = 8 * 1024 * 1024; // 8 MiB = 32 x 256 KiB

    // returns response JSON body on success
    public static async Task<(bool Ok, string Body, string? Error)> PutAsync(
        HttpClient client, Uri sessionUri, Stream data, string contentType, string? accessToken)
    {
        if (!data.CanSeek) return (false, "", "Upload stream must be seekable.");

        var total = data.Length;
        long offset = 0;
        var failures = 0;

        while (true)
        {
            if (offset >= total)
            {
                var check = await QueryAsync(client, sessionUri, accessToken);
                if (check.Done) return (true, check.Body!, null);
                if (check.Offset is null) return (false, "", "Lost upload session after last chunk.");
                offset = check.Offset.Value;
            }

            var want = (int)Math.Min(ChunkSize, total - offset);
            var rented = ArrayPool<byte>.Shared.Rent(want);
            int read;
            try
            {
                data.Position = offset;
                var got = 0;
                while (got < want)
                {
                    var n = await data.ReadAsync(rented.AsMemory(got, want - got));
                    if (n == 0) break;
                    got += n;
                }
                read = got;
            }
            catch (Exception ex)
            {
                ArrayPool<byte>.Shared.Return(rented);
                return (false, "", "Could not read local file: " + ex.Message);
            }

            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Put, sessionUri)
                {
                    Content = new ByteArrayContent(rented, 0, read)
                };
                req.Content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
                req.Content.Headers.ContentRange = new ContentRangeHeaderValue(offset, offset + read - 1, total);
                if (accessToken is not null)
                    req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

                using var res = await client.SendAsync(req, HttpCompletionOption.ResponseContentRead);
                if (res.StatusCode == HttpStatusCode.PermanentRedirect) // 308: more chunks needed
                {
                    offset = RangeNext(res) ?? offset + read;
                    failures = 0;
                    continue;
                }
                if (res.IsSuccessStatusCode) // 200 / 201: finished
                    return (true, await res.Content.ReadAsStringAsync(), null);

                var errBody = await res.Content.ReadAsStringAsync();
                var status = (int)res.StatusCode;
                // 4xx other than 408/429 won't fix themselves
                if (status >= 400 && status < 500 && status is not (408 or 429))
                    return (false, errBody, $"Upload rejected with {(status)}: {Short(errBody)}");
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or OperationCanceledException)
            {
                // network dropped mid-chunk: fall through to retry
            }
            finally
            {
                ArrayPool<byte>.Shared.Return(rented);
            }

            failures++;
            if (failures > 5) return (false, "", "Upload failed after 5 retries.");
            await Task.Delay(TimeSpan.FromSeconds(Math.Min(20, failures * 3)));

            // ask Google how many bytes it actually saved before resending
            var probe = await QueryAsync(client, sessionUri, accessToken);
            if (probe.Done) return (true, probe.Body!, null);
            if (probe.Offset is long confirmed) offset = confirmed;
        }
    }

    private static async Task<(bool Done, long? Offset, string? Body)> QueryAsync(
        HttpClient client, Uri sessionUri, string? accessToken)
    {
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Put, sessionUri)
            {
                Content = new ByteArrayContent(Array.Empty<byte>()) // Content-Length: 0
            };
            if (accessToken is not null)
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

            using var res = await client.SendAsync(req, HttpCompletionOption.ResponseContentRead);
            if (res.IsSuccessStatusCode)
                return (true, null, await res.Content.ReadAsStringAsync());
            if (res.StatusCode == HttpStatusCode.PermanentRedirect)
                return (false, RangeNext(res) ?? 0, null);
            return (false, null, null);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or OperationCanceledException)
        {
            return (false, null, null);
        }
    }

    private static long? RangeNext(HttpResponseMessage res)
    {
        if (!res.Headers.TryGetValues("Range", out var values)) return null;
        var raw = values.FirstOrDefault(); // e.g. "bytes=0-1048575"
        var dash = raw?.LastIndexOf('-') ?? -1;
        if (dash < 0 || !long.TryParse(raw!.AsSpan(dash + 1), out var lastByte)) return null;
        return lastByte + 1;
    }

    private static string Short(string s) => s[..Math.Min(200, s.Length)];
}