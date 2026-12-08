using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
namespace PIGv4.Models;
/// <summary>
/// Signs a user out when an admin deactivates or deletes them, changes their password or their role.
/// Checks the database at most every 30 seconds per user (admin actions clear the cache right away).
/// </summary>
public static class UserSessionValidator
{
    private static readonly TimeSpan CacheFor = TimeSpan.FromSeconds(30);
    private record UserState(bool Allowed, string Role, string? Stamp);
    public static string CacheKey(int userId) => "pig-user-state:" + userId;
    public static void Forget(IMemoryCache cache, int userId) => cache.Remove(CacheKey(userId));
    public static async Task ValidateAsync(CookieValidatePrincipalContext ctx)
    {
        var principal = ctx.Principal;
        if (principal == null || !int.TryParse(principal.FindFirstValue("UserId"), out var userId))
        {
            await Reject(ctx);
            return;
        }
        var services = ctx.HttpContext.RequestServices;
        var cache = services.GetRequiredService<IMemoryCache>();
        var state = await cache.GetOrCreateAsync(CacheKey(userId), async entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = CacheFor;
            var db = services.GetRequiredService<PigContext>();
            var u = await db.AppUser.AsNoTracking()
                .Where(x => x.AppUserId == userId)
                .Select(x => new { x.IsActive, x.IsApproved, x.Role, x.SecurityStamp })
                .FirstOrDefaultAsync();
            return u == null ? new UserState(false, "", null) : new UserState(u.IsActive && u.IsApproved, u.Role, u.SecurityStamp);
        });
        var cookieStamp = principal.FindFirstValue("Stamp");
        var cookieRole = principal.FindFirstValue(ClaimTypes.Role);
        // Cookies from before stamps existed have no Stamp claim: still checked for active, approved and role.
        if (state == null || !state.Allowed || cookieRole != state.Role
            || (cookieStamp != null && cookieStamp != state.Stamp))
            await Reject(ctx);
    }
    private static async Task Reject(CookieValidatePrincipalContext ctx)
    {
        ctx.RejectPrincipal();
        await ctx.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    }
}
