using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
namespace PIGv4.Models;
/// <summary>
/// Password hashing with ASP.NET Core's PasswordHasher (PBKDF2, salted, iterated).
/// Old PIG hashes (unsalted SHA-256 hex) still verify and are upgraded on the next login.
/// </summary>
public static class PasswordService
{
    public const int MinLength = 8;
    private static readonly PasswordHasher<AppUser> Hasher = new();
    private static readonly Regex LegacySha256 = new("^[0-9a-f]{64}$", RegexOptions.Compiled);
    public static string Hash(string password) => Hasher.HashPassword(null!, password);
    public static bool IsLegacy(string hash) => LegacySha256.IsMatch(hash ?? "");
    /// <summary>True if the password matches. <paramref name="needsRehash"/> is true for old-format hashes.</summary>
    public static bool Verify(string password, string hash, out bool needsRehash)
    {
        needsRehash = false;
        if (string.IsNullOrEmpty(hash)) return false;
        if (IsLegacy(hash))
        {
            var legacy = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(password)));
            var ok = CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(legacy), Encoding.ASCII.GetBytes(hash));
            needsRehash = ok;
            return ok;
        }
        PasswordVerificationResult result;
        try { result = Hasher.VerifyHashedPassword(null!, hash, password); }
        catch (FormatException) { return false; }
        needsRehash = result == PasswordVerificationResult.SuccessRehashNeeded;
        return result != PasswordVerificationResult.Failed;
    }
    /// <summary>Null if acceptable, otherwise the reason.</summary>
    public static string? Validate(string? password) =>
        string.IsNullOrEmpty(password) || password.Length < MinLength
            ? $"Password must be at least {MinLength} characters."
            : null;
    public static string NewStamp() => Guid.NewGuid().ToString("N");
}
