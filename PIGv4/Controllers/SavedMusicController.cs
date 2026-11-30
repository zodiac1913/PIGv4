using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PIGv4.Models;
namespace PIGv4.Controllers;
/// <summary>Per-user saved home page selections ("Saved Music" in the navbar).</summary>
public class SavedMusicController : Controller
{
    private const int MaxNameLength = 100;
    private const int MaxSelectionsLength = 256 * 1024;
    private readonly PigContext _context;
    public SavedMusicController(PigContext context) => _context = context;
    private int? CurrentUserId =>
        int.TryParse(User.FindFirstValue("UserId"), out var id) ? id : null;
    [HttpGet]
    public async Task<IActionResult> List()
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var items = await _context.SavedMusic
            .Where(s => s.AppUserId == userId)
            .Select(s => new { id = s.SavedMusicId, name = s.Name, created = s.Created })
            .ToListAsync();
        return Json(items);
    }
    [HttpGet]
    public async Task<IActionResult> Get(int id)
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var item = await _context.SavedMusic.FirstOrDefaultAsync(s => s.SavedMusicId == id && s.AppUserId == userId);
        if (item == null) return NotFound();
        return Content(item.Selections, "application/json");
    }
    /// <summary>Save selections under a name. Same name (any case) replaces the existing one.</summary>
    [HttpPost]
    public async Task<IActionResult> Save([FromBody] SaveMusicRequest req)
    {
        if (CurrentUserId is not int userId) return Unauthorized();
        var name = req.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > MaxNameLength)
            return BadRequest(new { error = $"Name must be 1 to {MaxNameLength} characters." });
        if (req.Selections.ValueKind != JsonValueKind.Object)
            return BadRequest(new { error = "Selections are missing." });
        var json = req.Selections.GetRawText();
        if (json.Length > MaxSelectionsLength)
            return BadRequest(new { error = "Too many selections to save." });
        var lower = name.ToLower();
        var item = await _context.SavedMusic.FirstOrDefaultAsync(s => s.AppUserId == userId && s.Name.ToLower() == lower);
        if (item == null)
        {
            item = new SavedMusic { AppUserId = userId };
            _context.SavedMusic.Add(item);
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
        var item = await _context.SavedMusic.FirstOrDefaultAsync(s => s.SavedMusicId == id && s.AppUserId == userId);
        if (item == null) return NotFound();
        _context.SavedMusic.Remove(item);
        await _context.SaveChangesAsync();
        return Ok();
    }
}
public class SaveMusicRequest
{
    public string? Name { get; set; }
    public JsonElement Selections { get; set; }
}
