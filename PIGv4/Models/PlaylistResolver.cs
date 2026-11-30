using Microsoft.EntityFrameworkCore;

namespace PIGv4.Models;

/// <summary>
/// Manages two cache tables:
/// 1. PieceLookup — all song metadata without the Mp3 blob (~few MB vs 13GB Piece table)
/// 2. PlaylistSong — denormalized (ListId, PieceId) for instant playlist queries
/// All browse/filter queries go through PieceLookup. The Piece table is only touched for streaming.
/// </summary>
public static class PlaylistResolver
{
    // ── Playlist resolution ──────────────────────────────────────────

    public static async Task<List<int>> ResolvePieceIds(PigContext context, List<int> listIds)
    {
        if (listIds.Count == 0) return new List<int>();
        return await context.PlaylistSong
            .Where(ps => listIds.Contains(ps.ListId))
            .Select(ps => ps.PieceId)
            .Distinct()
            .ToListAsync();
    }

    // ── Membership rules ─────────────────────────────────────────────
    // Ticks on a song (ListFilter row) for a Gen Playlist mean:
    //   Artist only      → every song by that artist is in the playlist
    //   Title only       → just that song (this exact file)
    //   Title + Artist   → just that song: every copy with the same title by the same artist
    // Bump RuleVersion whenever these rules change; the cache is rebuilt once on next start.
    public const string RuleVersion = "2";
    /// <summary>INSERT statements that fill PlaylistSong. {0} is replaced by an extra WHERE condition on lf.</summary>
    private static readonly string[] MembershipSql =
    {
        // Title only: this exact file
        @"INSERT OR IGNORE INTO PlaylistSong (ListId, PieceId)
          SELECT DISTINCT lf.ListId, h.PieceId
          FROM ListFilter lf
          INNER JOIN PieceLookup h ON h.AudioHash = lf.AudioHash
          WHERE lf.HasTitle = 1 {0}",
        // Title + Artist: every copy of that song (same artist, same title)
        @"INSERT OR IGNORE INTO PlaylistSong (ListId, PieceId)
          SELECT DISTINCT lf.ListId, h2.PieceId
          FROM ListFilter lf
          INNER JOIN PieceLookup h1 ON h1.AudioHash = lf.AudioHash
          INNER JOIN PieceLookup h2 ON h2.Artist = h1.Artist AND h2.Title = h1.Title COLLATE NOCASE
          WHERE lf.HasTitle = 1 AND lf.HasArtist = 1
          AND h1.Artist IS NOT NULL AND h1.Artist <> '' AND h1.Title IS NOT NULL AND h1.Title <> '' {0}",
        // Artist only: every song by that artist
        @"INSERT OR IGNORE INTO PlaylistSong (ListId, PieceId)
          SELECT DISTINCT lf.ListId, h2.PieceId
          FROM ListFilter lf
          INNER JOIN PieceLookup h1 ON h1.AudioHash = lf.AudioHash
          INNER JOIN PieceLookup h2 ON h2.Artist = h1.Artist
          WHERE lf.HasArtist = 1 AND (lf.HasTitle = 0 OR lf.HasTitle IS NULL)
          AND h1.Artist IS NOT NULL AND h1.Artist <> '' {0}"
    };
    public static async Task RebuildPlaylist(PigContext context, int listId)
    {
        await EnsureTables(context);
        await context.Database.ExecuteSqlRawAsync(
            "DELETE FROM PlaylistSong WHERE ListId = {0}", listId);
        foreach (var sql in MembershipSql)
            await context.Database.ExecuteSqlRawAsync(string.Format(sql, "AND lf.ListId = {0}"), listId);
    }
    public static async Task RebuildPlaylists(PigContext context, IEnumerable<int> listIds)
    {
        foreach (var id in listIds)
            await RebuildPlaylist(context, id);
    }

    // ── Startup ──────────────────────────────────────────────────────

    public static async Task RebuildAll(PigContext context)
    {
        await EnsureTables(context);
        await RefreshLookup(context);
        await context.Database.OpenConnectionAsync();
        await context.Database.ExecuteSqlRawAsync(
            "CREATE TABLE IF NOT EXISTS PigMeta (Key TEXT PRIMARY KEY, Value TEXT)");
        var version = await context.Database
            .SqlQueryRaw<string>("SELECT Value FROM PigMeta WHERE Key = 'PlaylistRuleVersion'")
            .ToListAsync();
        using var cmd = context.Database.GetDbConnection().CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM PlaylistSong";
        var existing = Convert.ToInt64(await cmd.ExecuteScalarAsync());
        if (existing > 0 && version.FirstOrDefault() == RuleVersion) return;
        Console.WriteLine($"Rebuilding Gen Playlist cache (rules v{RuleVersion})...");
        using (var tx = await context.Database.BeginTransactionAsync())
        {
            await context.Database.ExecuteSqlRawAsync("DELETE FROM PlaylistSong");
            foreach (var sql in MembershipSql)
                await context.Database.ExecuteSqlRawAsync(string.Format(sql, ""));
            await context.Database.ExecuteSqlRawAsync(
                "INSERT OR REPLACE INTO PigMeta (Key, Value) VALUES ('PlaylistRuleVersion', {0})", RuleVersion);
            await tx.CommitAsync();
        }
        cmd.CommandText = "SELECT COUNT(*) FROM PlaylistSong";
        Console.WriteLine($"Gen Playlist cache rebuilt: {await cmd.ExecuteScalarAsync()} entries");
    }
    // ── PieceLookup management ───────────────────────────────────────

    /// <summary>
    /// Populate PieceLookup from Piece if empty. One-time cost on first boot.
    /// Also syncs any Piece rows missing from PieceLookup (e.g. after failed imports).
    /// </summary>
    public static async Task RefreshLookup(PigContext context)
    {
        await context.Database.OpenConnectionAsync();
        
        // Always sync missing entries
        await context.Database.ExecuteSqlRawAsync(@"
            INSERT OR IGNORE INTO PieceLookup (PieceId, AudioHash, Artist, Title, Album, Genre, Year, BPM, Seconds, SourceFolder, FileName, FileSize, IsNew, AlbumArtUrl, AlbumArtChecked)
            SELECT PieceId, AudioHash, COALESCE(Artist,''), COALESCE(Title,''), COALESCE(Album,''), COALESCE(Genre,''), COALESCE(Year,0), COALESCE(BPM,0), COALESCE(Seconds,0), COALESCE(SourceFolder,''), FileName, COALESCE(FileSize,0), IsNew, COALESCE(AlbumArtUrl,''), AlbumArtChecked
            FROM Piece
            WHERE PieceId NOT IN (SELECT PieceId FROM PieceLookup)");
    }

    /// <summary>Add or update a single song in the lookup. Call after import or tag edit.</summary>
    public static async Task UpdateLookup(PigContext context, Piece piece)
    {
        await EnsureTables(context);
        
        // Use parameterized approach that EF Core can handle (no DBNull)
        var existing = await context.Database.ExecuteSqlRawAsync(
            "DELETE FROM PieceLookup WHERE PieceId = {0}", piece.PieceId);
        
        await context.Database.ExecuteSqlRawAsync(@"
            INSERT INTO PieceLookup 
            (PieceId, AudioHash, Artist, Title, Album, Genre, Year, BPM, Seconds, SourceFolder, FileName, FileSize, IsNew, AlbumArtUrl, AlbumArtChecked)
            VALUES ({0},{1},{2},{3},{4},{5},{6},{7},{8},{9},{10},{11},{12},{13},{14})",
            piece.PieceId,
            piece.AudioHash,
            piece.Artist ?? (object)"",
            piece.Title ?? (object)"",
            piece.Album ?? (object)"",
            piece.Genre ?? (object)"",
            piece.Year ?? (object)0,
            piece.BPM ?? (object)0,
            piece.Seconds ?? (object)0,
            piece.SourceFolder ?? (object)"",
            piece.FileName,
            piece.FileSize ?? (object)0,
            piece.IsNew ? 1 : 0,
            piece.AlbumArtUrl ?? (object)"",
            piece.AlbumArtChecked ? 1 : 0);
    }

    /// <summary>Remove a song from the lookup. Call after delete.</summary>
    public static async Task RemoveLookup(PigContext context, int pieceId)
    {
        await context.Database.ExecuteSqlRawAsync(
            "DELETE FROM PieceLookup WHERE PieceId = {0}", pieceId);
    }

    // ── Table setup ──────────────────────────────────────────────────

    private static async Task EnsureTables(PigContext context)
    {
        await context.Database.OpenConnectionAsync();

        await context.Database.ExecuteSqlRawAsync(@"
            CREATE TABLE IF NOT EXISTS PieceLookup (
                PieceId INTEGER PRIMARY KEY,
                AudioHash TEXT NOT NULL,
                Artist TEXT,
                Title TEXT,
                Album TEXT,
                Genre TEXT,
                Year INTEGER,
                BPM INTEGER,
                Seconds INTEGER,
                SourceFolder TEXT,
                FileName TEXT,
                FileSize INTEGER,
                IsNew INTEGER DEFAULT 1,
                AlbumArtUrl TEXT,
                AlbumArtChecked INTEGER DEFAULT 0
            )");
        await context.Database.ExecuteSqlRawAsync(
            "CREATE INDEX IF NOT EXISTS IX_PieceLookup_AudioHash ON PieceLookup(AudioHash)");
        await context.Database.ExecuteSqlRawAsync(
            "CREATE INDEX IF NOT EXISTS IX_PieceLookup_Artist ON PieceLookup(Artist)");
        await context.Database.ExecuteSqlRawAsync(
            "CREATE INDEX IF NOT EXISTS IX_PieceLookup_Genre ON PieceLookup(Genre)");
        await context.Database.ExecuteSqlRawAsync(
            "CREATE INDEX IF NOT EXISTS IX_PieceLookup_SourceFolder ON PieceLookup(SourceFolder)");

        await context.Database.ExecuteSqlRawAsync(@"
            CREATE TABLE IF NOT EXISTS PlaylistSong (
                PlaylistSongId INTEGER PRIMARY KEY AUTOINCREMENT,
                ListId INTEGER NOT NULL,
                PieceId INTEGER NOT NULL
            )");
        await context.Database.ExecuteSqlRawAsync(
            "CREATE INDEX IF NOT EXISTS IX_PlaylistSong_ListId ON PlaylistSong(ListId)");
        await context.Database.ExecuteSqlRawAsync(
            "CREATE UNIQUE INDEX IF NOT EXISTS IX_PlaylistSong_ListId_PieceId ON PlaylistSong(ListId, PieceId)");
    }
}
