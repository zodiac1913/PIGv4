using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
namespace PIGv4.Models;
/// <summary>A named snapshot of a user's home page music selections.</summary>
[Table("SavedMusic")]
public class SavedMusic
{
    public int SavedMusicId { get; set; }
    public int AppUserId { get; set; }
    [Required]
    [StringLength(100)]
    public string Name { get; set; } = "";
    /// <summary>JSON: playlists, folders, genres, artists, pickedSongIds, shuffle, repeatMode.</summary>
    [Required]
    public string Selections { get; set; } = "{}";
    public DateTime Created { get; set; } = DateTime.Now;

    // ── Sharing ──────────────────────────────────────────────────────
    /// <summary>The owner chose to share this set.</summary>
    public bool IsShared { get; set; }
    public DateTime? SharedAt { get; set; }
    /// <summary>Lineage id shared by an original and all its copies. Null = never shared and not a copy.</summary>
    [StringLength(32)]
    public string? ShareGroup { get; set; }
    /// <summary>The one set in a lineage that everyone sees. Other shared members are hidden backups.</summary>
    public bool IsShareParent { get; set; }
    /// <summary>Owner's name when last shared; shown if the owner's account is deleted.</summary>
    [StringLength(50)]
    public string? OwnerName { get; set; }
    /// <summary>For copies: name and selections as copied, used to decide when a copy becomes its own original.</summary>
    [StringLength(100)]
    public string? OriginalName { get; set; }
    public string? OriginalSelections { get; set; }
}
