using System.Diagnostics;
using System.Text.RegularExpressions;
namespace PIGv4.Models;
/// <summary>
/// One log line per failed request on the player, Saved Music and user admin endpoints.
/// Successful requests are not logged. Read with: docker logs pigv4-pig-1 | grep PROBLEM
/// </summary>
public static class ProblemLog
{
    private static readonly string[] Watched = { "/Player", "/SavedMusic", "/UserAdmin", "/Songs" };
    private static readonly Regex Unsafe = new(@"[\r\n\t]+", RegexOptions.Compiled);
    /// <summary>Strip line breaks so a value can't fake extra log lines; cap the length.</summary>
    public static string Clean(string? value, int max = 200)
    {
        if (string.IsNullOrEmpty(value)) return "";
        var s = Unsafe.Replace(value, " ");
        return s.Length <= max ? s : s[..max] + "…";
    }
    public static string ShortAgent(string? ua)
    {
        ua ??= "";
        var device = ua.Contains("Tizen") || ua.Contains("SMART-TV") ? "SamsungTV"
            : ua.Contains("Android") ? "Android"
            : ua.Contains("iPhone") || ua.Contains("iPad") ? "iOS"
            : ua.Contains("CrOS") ? "Android(desktop mode)/ChromeOS"
            : ua.Contains("Windows") ? "Windows"
            : ua.Contains("Mac OS") ? "Mac"
            : ua.Contains("Linux") ? "Linux"
            : "other";
        var browser = ua.Contains("SamsungBrowser") ? "SamsungBrowser"
            : ua.Contains("Vivaldi") ? "Vivaldi"
            : ua.Contains("Edg/") ? "Edge"
            : ua.Contains("Firefox/") ? "Firefox"
            : ua.Contains("Chrome/") ? "Chrome"
            : ua.Contains("Safari/") ? "Safari"
            : ua.Length == 0 ? "none" : "other";
        return device + "/" + browser;
    }
    public static string User(HttpContext ctx) =>
        ctx.User?.Identity?.IsAuthenticated == true ? Clean(ctx.User.Identity!.Name, 60) : "-";
    public static void Write(string line) => Console.WriteLine("PROBLEM " + line);
    public static async Task Middleware(HttpContext ctx, Func<Task> next)
    {
        var path = ctx.Request.Path.Value ?? "";
        if (!Watched.Any(w => path.StartsWith(w, StringComparison.OrdinalIgnoreCase))) { await next(); return; }
        var sw = Stopwatch.StartNew();
        string? error = null;
        try { await next(); }
        catch (Exception ex) { error = ex.GetType().Name + ": " + ex.Message; throw; }
        finally
        {
            var status = error != null ? 500 : ctx.Response.StatusCode;
            var location = ctx.Response.Headers.Location.ToString();
            var toLogin = status is 301 or 302 && location.Contains("/Account/Login", StringComparison.OrdinalIgnoreCase);
            // "No album art yet" is a normal 404 while the lookup runs
            var expected = status == 404 && path.StartsWith("/Player/AlbumArt", StringComparison.OrdinalIgnoreCase);
            if ((status >= 400 && !expected) || toLogin || error != null)
            {
                // Song id is useful; the Samsung TV ticket (st=) is a credential and is never logged
                var id = ctx.Request.Query["id"].ToString();
                var range = ctx.Request.Headers.Range.ToString();
                Write($"server {ctx.Request.Method} {Clean(path, 80)}{(id != "" ? " id=" + Clean(id, 12) : "")} " +
                      $"-> {status}{(toLogin ? " (not logged in)" : "")} user={User(ctx)} " +
                      $"device={ShortAgent(ctx.Request.Headers.UserAgent)}" +
                      $"{(range != "" ? " range=" + Clean(range, 30) : "")} {sw.ElapsedMilliseconds}ms" +
                      $"{(error != null ? " error=" + Clean(error) : "")}");
            }
        }
    }
}
