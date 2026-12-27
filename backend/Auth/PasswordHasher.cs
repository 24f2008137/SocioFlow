using System.Security.Cryptography;
using System.Text;
using Konscious.Security.Cryptography;

public static class PasswordHasher
{
	public static string Hash(string password)
	{
		var salt = RandomNumberGenerator.GetBytes(16);
		var hash = Compute(password, salt);
		return $"argon2id${Convert.ToBase64String(salt)}${Convert.ToBase64String(hash)}";
	}

	public static bool Verify(string password, string stored)
	{
		var parts = stored.Split('$');
		if (parts.Length != 3 || parts[0] != "argon2id") return false;
		var salt = Convert.FromBase64String(parts[1]);
		var expected = Convert.FromBase64String(parts[2]);
		return CryptographicOperations.FixedTimeEquals(Compute(password, salt), expected);
	}

	private static byte[] Compute(string password, byte[] salt)
	{
		using var argon = new Argon2id(Encoding.UTF8.GetBytes(password))
		{
			Salt = salt,
			DegreeOfParallelism = 4,
			MemorySize = 65536,   // 64 MB
			Iterations = 3
		};
		return argon.GetBytes(32);
	}
}