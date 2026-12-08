using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PIGv4.Models;
namespace PIGv4.Controllers;
/// <summary>
/// Saved Music: per-user snapshots of home page selections, optionally shared.
/// Sharing rules (lineage = an original and its copies, linked by ShareGroup):
///  - Each lineage shows once, as its parent. Other shared members are hidden backups.
///  - When the parent stops being shared or is deleted, the member shared earliest becomes the parent.
///  - A copy is its own original only once it is at least 33% different and renamed.
///  - An original can't be shared while it is less than 33% different from another user's shared music.
/// </summary>
public class SavedMusicController : Controller
{
    private const int MaxNameLength = 100;
    private const int MaxSelectionsLength = 256 * 1024;
    private readonly PigContext _context;
    public SavedMusicController(PigContext context) => _context = context;
    private int? CurrentUserId => int.TryParse(User.FindFirstValue("UserId"), out var id) ? id : null;
    private bool IsAdmin => User.IsInRole("Admin");
    private IActionResult Fail(string error) => BadRequest(new { error });

    /// <summary>Visible to everyone: shared parents.</summary>
    private IQueryable<SavedMusic> VisibleShared => _context.SavedMusic.Where(s => s.IsShared && s.IsShareParent);

    [HttpGet]
    public async Task<IActionResult> List()
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var mine = await _context.SavedMusic.Where(s => s.AppUserId == userId).ToListAsync();
        var shared = await VisibleShared.Where(s => s.AppUserId != userId).ToListAsync();
        var ownerIds = shared.Select(s => s.AppUserId).Distinct().ToList();
        var owners = await _context.AppUser.Where(u => ownerIds.Contains(u.AppUserId))
            .Select(u => new { u.AppUserId, u.Username, u.DisplayName }).ToDictionaryAsync(u => u.AppUserId);
        var me = await _context.AppUser.Where(u => u.AppUserId == userId)
            .Select(u => new { u.Username, u.DisplayName }).FirstOrDefaultAsync();
        // Who made each lineage I copied from (shown as "copy of Bob's")
        var myGroups = mine.Where(s => s.ShareGroup != null && !s.IsShareParent).Select(s => s.ShareGroup).Distinct().ToList();
        var parents = await VisibleShared.Where(s => myGroups.Contains(s.ShareGroup))
            .Select(s => new { s.ShareGroup, s.AppUserId, s.OwnerName }).ToListAsync();
        var parentOwnerIds = parents.Select(p => p.AppUserId).Distinct().ToList();
        var parentOwners = await _context.AppUser.Where(u => parentOwnerIds.Contains(u.AppUserId))
            .Select(u => new { u.AppUserId, Name = u.DisplayName ?? u.Username }).ToDictionaryAsync(u => u.AppUserId, u => u.Name);
        string? CopyOf(SavedMusic s)
        {
            if (s.ShareGroup == null || s.IsShareParent || s.OriginalSelections == null) return null;
            var p = parents.FirstOrDefault(x => x.ShareGroup == s.ShareGroup);
            if (p == null) return "";
            return parentOwners.TryGetValue(p.AppUserId, out var n) ? n : (p.OwnerName ?? "");
        }
        return Json(new
        {
            isAdmin = IsAdmin,
            me = new { id = userId, name = me == null ? "" : (string.IsNullOrWhiteSpace(me.DisplayName) ? me.Username : me.DisplayName) },
            mine = mine.Select(s => new
            {
                id = s.SavedMusicId, name = s.Name, created = s.Created,
                isShared = s.IsShared,
                isBackup = s.IsShared && !s.IsShareParent,
                copyOf = CopyOf(s)
            }),
            shared = shared.GroupBy(s => s.AppUserId).Select(g =>
            {
                var owner = owners.TryGetValue(g.Key, out var o) ? o : null;
                var name = owner == null
                    ? (g.First().OwnerName ?? "Unknown") + " (former user)"
                    : (string.IsNullOrWhiteSpace(owner.DisplayName) ? owner.Username : owner.DisplayName);
                return new
                {
                    ownerId = g.Key, ownerName = name,
                    items = g.Select(s => new { id = s.SavedMusicId, name = s.Name, created = s.SharedAt ?? s.Created })
                };
            }).OrderBy(x => x.ownerName, StringComparer.OrdinalIgnoreCase)
        });
    }

    /// <summary>Selections for your own set, or any set that is shared and visible.</summary>
    [HttpGet]
    public async Task<IActionResult> Get(int id)
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var item = await _context.SavedMusic.FirstOrDefaultAsync(s => s.SavedMusicId == id
            && (s.AppUserId == userId || (s.IsShared && s.IsShareParent)));
        if (item == null) return NotFound();
        return Content(item.Selections, "application/json");
    }

    /// <summary>Save selections under a name. Same name (any case) replaces your existing one.</summary>
    [HttpPost]
    public async Task<IActionResult> Save([FromBody] SaveMusicRequest req)
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var name = req.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > MaxNameLength)
            return Fail($"Name must be 1 to {MaxNameLength} characters.");
        if (req.Selections.ValueKind != JsonValueKind.Object)
            return Fail("Selections are missing.");
        var json = req.Selections.GetRawText();
        if (json.Length > MaxSelectionsLength)
            return Fail("Too many selections to save.");
        var lower = name.ToLower();
        var item = await _context.SavedMusic.FirstOrDefaultAsync(s => s.AppUserId == userId && s.Name.ToLower() == lower);
        if (item == null)
        {
            item = new SavedMusic { AppUserId = userId };
            _context.SavedMusic.Add(item);
        }
        else if (item.IsShared && item.IsShareParent)
        {
            // Updating a shared original: it must not become a near-copy of someone else's shared music
            var clash = await FindTooSimilar(userId, json, item.ShareGroup);
            if (clash != null) return Fail(clash);
        }
        item.Name = name;
        item.Selections = json;
        item.Created = DateTime.Now;
        await _context.SaveChangesAsync();
        return Json(new { id = item.SavedMusicId });
    }

    [HttpPost]
    public async Task<IActionResult> Delete(int id)
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var item = await _context.SavedMusic.FirstOrDefaultAsync(s => s.SavedMusicId == id);
        if (item == null) return NotFound();
        var ownsIt = item.AppUserId == userId;
        // Admins may remove other people's shared music; nobody else touches other people's music
        if (!ownsIt && !(IsAdmin && item.IsShared)) return NotFound();
        await using var tx = await _context.Database.BeginTransactionAsync();
        var wasParent = item.IsShared && item.IsShareParent;
        var group = item.ShareGroup;
        _context.SavedMusic.Remove(item);
        await _context.SaveChangesAsync();
        if (wasParent) await PromoteNextParent(group);
        await tx.CommitAsync();
        return Ok();
    }

    /// <summary>Share or stop sharing. Owners toggle their own; admins can only stop sharing others'.</summary>
    [HttpPost]
    public async Task<IActionResult> Share([FromBody] ShareMusicRequest req)
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var item = await _context.SavedMusic.FirstOrDefaultAsync(s => s.SavedMusicId == req.Id);
        if (item == null) return NotFound();
        var ownsIt = item.AppUserId == userId;
        if (!ownsIt && !(IsAdmin && item.IsShared && !req.Share)) return NotFound();
        await using var tx = await _context.Database.BeginTransactionAsync();
        string message;
        if (!req.Share)
        {
            if (!item.IsShared) return Json(new { message = "Not shared." });
            var wasParent = item.IsShareParent;
            item.IsShared = false;
            item.IsShareParent = false;
            item.SharedAt = null;
            await _context.SaveChangesAsync();
            if (wasParent) await PromoteNextParent(item.ShareGroup);
            message = ownsIt ? $"\"{item.Name}\" is private now." : $"Stopped sharing \"{item.Name}\".";
        }
        else
        {
            if (item.IsShared) return Json(new { message = "Already shared." });
            // A copy becomes its own original once it is different enough and renamed
            if (item.ShareGroup != null && item.OriginalSelections != null && !item.IsShareParent)
            {
                var diff = SavedMusicSimilarity.Difference(item.Selections, item.OriginalSelections);
                var renamed = !string.Equals(item.Name.Trim(), item.OriginalName?.Trim(), StringComparison.OrdinalIgnoreCase);
                if (diff >= SavedMusicSimilarity.MinDifference && renamed)
                {
                    item.ShareGroup = null;
                    item.OriginalName = null;
                    item.OriginalSelections = null;
                }
            }
            if (item.ShareGroup == null)
            {
                var clash = await FindTooSimilar(userId, item.Selections, null);
                if (clash != null) return Fail(clash);
                item.ShareGroup = Guid.NewGuid().ToString("N");
            }
            var hasParent = await _context.SavedMusic.AnyAsync(s => s.ShareGroup == item.ShareGroup
                && s.SavedMusicId != item.SavedMusicId && s.IsShared && s.IsShareParent);
            item.IsShared = true;
            item.IsShareParent = !hasParent;
            item.SharedAt = DateTime.Now;
            item.OwnerName = await OwnerDisplayName(userId);
            await _context.SaveChangesAsync();
            message = item.IsShareParent
                ? $"\"{item.Name}\" is shared."
                : $"\"{item.Name}\" is shared as a backup. It shows for everyone if the original stops being shared.";
        }
        await tx.CommitAsync();
        return Json(new { message });
    }

    /// <summary>Copy someone's shared music into your own list (linked to the original).</summary>
    [HttpPost]
    public async Task<IActionResult> Copy([FromBody] CopyMusicRequest req)
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var src = await VisibleShared.FirstOrDefaultAsync(s => s.SavedMusicId == req.Id);
        if (src == null) return NotFound(new { error = "That shared music is no longer available." });
        if (src.AppUserId == userId) return Fail("That's already yours.");
        var existing = await _context.SavedMusic.FirstOrDefaultAsync(s => s.AppUserId == userId && s.ShareGroup == src.ShareGroup);
        if (existing != null) return Fail($"You already have a copy: \"{existing.Name}\".");
        var myNames = (await _context.SavedMusic.Where(s => s.AppUserId == userId).Select(s => s.Name).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var name = src.Name;
        for (var n = 1; myNames.Contains(name); n++)
            name = Truncate(src.Name, MaxNameLength - 10) + (n == 1 ? " (copy)" : $" (copy {n})");
        var copy = new SavedMusic
        {
            AppUserId = userId,
            Name = name,
            Selections = src.Selections,
            Created = DateTime.Now,
            ShareGroup = src.ShareGroup,
            OriginalName = src.Name,
            OriginalSelections = src.Selections
        };
        _context.SavedMusic.Add(copy);
        await _context.SaveChangesAsync();
        return Json(new { id = copy.SavedMusicId, name = copy.Name });
    }

    private async Task PromoteNextParent(string? group)
    {
        if (group == null) return;
        if (await _context.SavedMusic.AnyAsync(s => s.ShareGroup == group && s.IsShared && s.IsShareParent)) return;
        var next = await _context.SavedMusic.Where(s => s.ShareGroup == group && s.IsShared)
            .OrderBy(s => s.SharedAt).FirstOrDefaultAsync();
        if (next == null) return;
        next.IsShareParent = true;
        await _context.SaveChangesAsync();
    }

    /// <summary>Error message if these selections are under 33% different from another user's shared music.</summary>
    private async Task<string?> FindTooSimilar(int userId, string selections, string? ownGroup)
    {
        var others = await VisibleShared.Where(s => s.AppUserId != userId && (ownGroup == null || s.ShareGroup != ownGroup))
            .Select(s => new { s.Name, s.Selections, s.AppUserId, s.OwnerName }).ToListAsync();
        foreach (var o in others)
        {
            var diff = SavedMusicSimilarity.Difference(selections, o.Selections);
            if (diff < SavedMusicSimilarity.MinDifference)
            {
                var owner = await OwnerDisplayName(o.AppUserId) ?? o.OwnerName ?? "another user";
                return $"This is only {SavedMusicSimilarity.Percent(diff)}% different from {owner}'s \"{o.Name}\". " +
                       "Copy theirs instead, or change at least a third of the selections.";
            }
        }
        return null;
    }

    private async Task<string?> OwnerDisplayName(int userId) =>
        await _context.AppUser.Where(u => u.AppUserId == userId)
            .Select(u => string.IsNullOrEmpty(u.DisplayName) ? u.Username : u.DisplayName).FirstOrDefaultAsync();

    private static string Truncate(string s, int max) => s.Length <= max ? s : s[..max];
}
public class SaveMusicRequest
{
    public string? Name { get; set; }
    public JsonElement Selections { get; set; }
}
public class ShareMusicRequest { public int Id { get; set; } public bool Share { get; set; } }
public class CopyMusicRequest { public int Id { get; set; } }
