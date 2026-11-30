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
}
