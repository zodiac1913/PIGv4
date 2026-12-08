using System.Text.Json;
namespace PIGv4.Models;
/// <summary>How different two Saved Music selections are (0 = same, 1 = nothing in common).</summary>
public static class SavedMusicSimilarity
{
    /// <summary>A copy needs at least this much change (and a new name) to count as its own original.</summary>
    public const double MinDifference = 1.0 / 3.0;
    public static HashSet<string> Items(string? json)
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(json)) return set;
        try
        {
            using var doc = JsonDocument.Parse(json);
            void Add(string prop, string prefix)
            {
                if (!doc.RootElement.TryGetProperty(prop, out var arr) || arr.ValueKind != JsonValueKind.Array) return;
                foreach (var v in arr.EnumerateArray())
                {
                    var s = v.ValueKind == JsonValueKind.String ? v.GetString() : v.GetRawText();
                    if (!string.IsNullOrWhiteSpace(s)) set.Add(prefix + s.Trim());
                }
            }
            Add("playlists", "p:"); Add("folders", "f:"); Add("genres", "g:");
            Add("artists", "a:"); Add("pickedSongIds", "s:");
        }
        catch (JsonException) { }
        return set;
    }
    /// <summary>Jaccard distance between the two sets of selections.</summary>
    public static double Difference(string? a, string? b)
    {
        var x = Items(a); var y = Items(b);
        var union = x.Count + y.Count - x.Intersect(y, StringComparer.OrdinalIgnoreCase).Count();
        if (union == 0) return 0;
        var common = x.Intersect(y, StringComparer.OrdinalIgnoreCase).Count();
        return 1.0 - (double)common / union;
    }
    public static int Percent(double d) => (int)Math.Round(d * 100);
}
