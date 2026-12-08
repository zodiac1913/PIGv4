using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using PIGv4.Models;
namespace PIGv4.Controllers;
/// <summary>JSON endpoints for the User Management page. All actions take a JSON body.</summary>
[Authorize(Roles = "Admin")]
public class UserAdminController : Controller
{
    private readonly PigContext _context;
    private readonly IMemoryCache _cache;
    public UserAdminController(PigContext context, IMemoryCache cache) { _context = context; _cache = cache; }
    private int CurrentUserId => int.TryParse(User.FindFirstValue("UserId"), out var id) ? id : 0;
    private object ToDto(AppUser u) => new
    {
        id = u.AppUserId,
        username = u.Username,
        displayName = u.DisplayName,
        role = u.Role,
        isApproved = u.IsApproved,
        isActive = u.IsActive,
        lastLogin = u.LastLogin,
        isSelf = u.AppUserId == CurrentUserId
    };
    private IActionResult Fail(string error) => BadRequest(new { error });
    private async Task<IActionResult> Saved(AppUser u, bool endSessions)
    {
        if (endSessions) u.SecurityStamp = PasswordService.NewStamp();
        await _context.SaveChangesAsync();
        UserSessionValidator.Forget(_cache, u.AppUserId);
        return Json(new { user = ToDto(u) });
    }
    /// <summary>Would this change leave no active admin?</summary>
    private async Task<bool> IsLastActiveAdmin(AppUser u) =>
        u.Role == "Admin" && u.IsActive && u.IsApproved &&
        !await _context.AppUser.AnyAsync(x => x.AppUserId != u.AppUserId && x.Role == "Admin" && x.IsActive && x.IsApproved);
    private async Task<(AppUser? user, IActionResult? error)> Load(int id, bool notSelf, string selfMessage)
    {
        var u = await _context.AppUser.FindAsync(id);
        if (u == null) return (null, NotFound(new { error = "That user no longer exists." }));
        if (notSelf && u.AppUserId == CurrentUserId) return (null, Fail(selfMessage));
        return (u, null);
    }
    [HttpGet]
    public async Task<IActionResult> List()
    {
        var users = await _context.AppUser.OrderBy(u => u.Username).ToListAsync();
        return Json(users.Select(ToDto));
    }
    [HttpPost]
    public async Task<IActionResult> Approve([FromBody] UserIdRequest req)
    {
        var (u, err) = await Load(req.Id, false, "");
        if (err != null) return err;
        u!.IsApproved = true;
        return await Saved(u, false);
    }
    /// <summary>Reject a pending registration (removes it).</summary>
    [HttpPost]
    public async Task<IActionResult> Reject([FromBody] UserIdRequest req)
    {
        var (u, err) = await Load(req.Id, true, "You can't reject yourself.");
        if (err != null) return err;
        if (u!.IsApproved) return Fail("Only pending users can be rejected. Use Delete instead.");
        return await RemoveUser(u);
    }
    [HttpPost]
    public async Task<IActionResult> ToggleActive([FromBody] UserIdRequest req)
    {
        var (u, err) = await Load(req.Id, true, "You can't deactivate yourself.");
        if (err != null) return err;
        if (u!.IsActive && await IsLastActiveAdmin(u)) return Fail("This is the last active admin, so it can't be deactivated.");
        u.IsActive = !u.IsActive;
        return await Saved(u, !u.IsActive);
    }
    [HttpPost]
    public async Task<IActionResult> ToggleRole([FromBody] UserIdRequest req)
    {
        var (u, err) = await Load(req.Id, true, "You can't change your own role.");
        if (err != null) return err;
        if (u!.Role == "Admin" && await IsLastActiveAdmin(u)) return Fail("This is the last active admin, so it can't lose admin rights.");
        u.Role = u.Role == "Admin" ? "User" : "Admin";
        return await Saved(u, true);
    }
    [HttpPost]
    public async Task<IActionResult> SetPassword([FromBody] SetPasswordRequest req)
    {
        var (u, err) = await Load(req.Id, false, "");
        if (err != null) return err;
        var problem = PasswordService.Validate(req.Password);
        if (problem != null) return Fail(problem);
        u!.PasswordHash = PasswordService.Hash(req.Password!);
        // Changing someone else's password signs them out everywhere; your own keeps this session working.
        var result = await Saved(u, u.AppUserId != CurrentUserId);
        return result;
    }
    [HttpPost]
    public async Task<IActionResult> SetDisplayName([FromBody] SetDisplayNameRequest req)
    {
        var (u, err) = await Load(req.Id, false, "");
        if (err != null) return err;
        var name = req.DisplayName?.Trim();
        if (name != null && name.Length > 50) return Fail("Display name can be at most 50 characters.");
        u!.DisplayName = string.IsNullOrEmpty(name) ? null : name;
        return await Saved(u, false);
    }
    [HttpPost]
    public async Task<IActionResult> Delete([FromBody] UserIdRequest req)
    {
        var (u, err) = await Load(req.Id, true, "You can't delete yourself.");
        if (err != null) return err;
        if (await IsLastActiveAdmin(u!)) return Fail("This is the last active admin, so it can't be deleted.");
        return await RemoveUser(u!);
    }
    private async Task<IActionResult> RemoveUser(AppUser u)
    {
        var id = u.AppUserId;
        await using var tx = await _context.Database.BeginTransactionAsync();
        // Shared music stays listed under the former user's name; private music is deleted
        var ownerName = string.IsNullOrWhiteSpace(u.DisplayName) ? u.Username : u.DisplayName;
        await _context.SavedMusic.Where(s => s.AppUserId == id && s.IsShared)
            .ExecuteUpdateAsync(x => x.SetProperty(s => s.OwnerName, ownerName));
        await _context.SavedMusic.Where(s => s.AppUserId == id && !s.IsShared).ExecuteDeleteAsync();
        await _context.ApiToken.Where(t => t.AppUserId == id).ExecuteDeleteAsync();
        _context.AppUser.Remove(u);
        await _context.SaveChangesAsync();
        await tx.CommitAsync();
        UserSessionValidator.Forget(_cache, id);
        return Json(new { deleted = id });
    }
}
public class UserIdRequest { public int Id { get; set; } }
public class SetPasswordRequest { public int Id { get; set; } public string? Password { get; set; } }
public class SetDisplayNameRequest { public int Id { get; set; } public string? DisplayName { get; set; } }
