using System.Security.Cryptography;
using System.Text;

public class TokenProtector
{
    private const byte Version = 1;
    private readonly byte[] _master;
    public int KeyVersion => 1;

    public TokenProtector(IConfiguration config)
    {
        var b64 = config["Crypto:MasterKey"] ?? throw new InvalidOperationException("Crypto:MasterKey is missing");
        _master = Convert.FromBase64String(b64);
        if (_master.Length != 32) throw new InvalidOperationException("Crypto:MasterKey must be 32 bytes.");
    }

    // layout: version(1) | wrapNonce(12) | wrapTag(16) | wrappedKey(32) | nonce(12) | tag(16) | ciphertext
    public byte[] Protect(string plaintext, string aad)
    {
        var dataKey = RandomNumberGenerator.GetBytes(32);
        var data = Encoding.UTF8.GetBytes(plaintext);
        var nonce = RandomNumberGenerator.GetBytes(12);
        var tag = new byte[16];
        var cipher = new byte[data.Length];
        using (var aes = new AesGcm(dataKey, 16))
            aes.Encrypt(nonce, data, cipher, tag, Encoding.UTF8.GetBytes(aad));

        var wrapNonce = RandomNumberGenerator.GetBytes(12);
        var wrapTag = new byte[16];
        var wrapped = new byte[32];
        using (var aes = new AesGcm(_master, 16))
            aes.Encrypt(wrapNonce, dataKey, wrapped, wrapTag);

        var blob = new byte[1 + 12 + 16 + 32 + 12 + 16 + cipher.Length];
        var o = 0;
        blob[o++] = Version;
        wrapNonce.CopyTo(blob, o); o += 12;
        wrapTag.CopyTo(blob, o); o += 16;
        wrapped.CopyTo(blob, o); o += 32;
        nonce.CopyTo(blob, o); o += 12;
        tag.CopyTo(blob, o); o += 16;
        cipher.CopyTo(blob, o);
        CryptographicOperations.ZeroMemory(dataKey);
        return blob;
    }

    public string Unprotect(byte[] blob, string aad)
    {
        if (blob.Length < 89 || blob[0] != Version) throw new CryptographicException("Bad token blob.");
        var s = blob.AsSpan(1);
        var dataKey = new byte[32];
        using (var aes = new AesGcm(_master, 16))
            aes.Decrypt(s[..12], s.Slice(28, 32), s.Slice(12, 16), dataKey);
        var cipher = s[88..];
        var plain = new byte[cipher.Length];
        using (var aes = new AesGcm(dataKey, 16))
            aes.Decrypt(s.Slice(60, 12), cipher, s.Slice(72, 16), plain, Encoding.UTF8.GetBytes(aad));
        CryptographicOperations.ZeroMemory(dataKey);
        return Encoding.UTF8.GetString(plain);
    }
}