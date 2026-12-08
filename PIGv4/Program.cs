using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using PIGv4.Models;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container.
builder.Services.AddControllersWithViews(options =>
{
    // Require authentication on all controllers by default
    var policy = new Microsoft.AspNetCore.Authorization.AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser().Build();
    options.Filters.Add(new Microsoft.AspNetCore.Mvc.Authorization.AuthorizeFilter(policy));
});

// Add Entity Framework
builder.Services.AddDbContext<PigContext>(options =>
    options.UseSqlite(builder.Configuration.GetConnectionString("DefaultConnection")));

// Add cookie authentication
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.LoginPath = "/Account/Login";
        options.LogoutPath = "/Account/Logout";
        options.ExpireTimeSpan = TimeSpan.FromDays(30);
        options.SlidingExpiration = true;
        // Sign out users an admin has deactivated, deleted, or whose password or role changed
        options.Events.OnValidatePrincipal = UserSessionValidator.ValidateAsync;
    });
builder.Services.AddMemoryCache();

var app = builder.Build();

// Auto-create database if it doesn't exist (for new users)
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<PigContext>();
    
    // Ensure the data directory exists
    var connStr = builder.Configuration.GetConnectionString("DefaultConnection") ?? "";
    var dbPath = connStr.Replace("Data Source=", "").Trim();
    if (!Path.IsPathRooted(dbPath))
        dbPath = Path.Combine(Directory.GetCurrentDirectory(), dbPath);
    var dbDir = Path.GetDirectoryName(Path.GetFullPath(dbPath));
    if (dbDir != null) Directory.CreateDirectory(dbDir);
    
    db.Database.EnsureCreated();
    // WAL lets readers (audio streams) keep going while something writes. Persistent; safe to run every start.
    // Revert with PRAGMA journal_mode=DELETE; if ever needed.
    try
    {
        var mode = db.Database.SqlQueryRaw<string>("PRAGMA journal_mode=WAL;").AsEnumerable().FirstOrDefault();
        Console.WriteLine($"SQLite journal mode: {mode}");
    }
    catch (Exception ex) { Console.WriteLine("Could not enable WAL: " + ex.Message); }
    
    // Create view and indexes if they don't exist (wrapped in try-catch for existing DBs)
    try { db.Database.ExecuteSqlRaw(@"
        DROP VIEW IF EXISTS PieceInfo;
        CREATE VIEW PieceInfo AS
        SELECT PieceId, AudioHash, Artist, Title, Genre, Album, Year, Seconds, BPM,
               FileName, FileSize, SourceFolder, Creator, Created, Editor, Edited, IsNew,
               AlbumArtUrl, AlbumArtChecked
        FROM Piece;
    "); } catch { }
    
    var indexes = new[] {
        "CREATE INDEX IF NOT EXISTS IX_Piece_SourceFolder ON Piece(SourceFolder);",
        "CREATE INDEX IF NOT EXISTS IX_Piece_Genre ON Piece(Genre);",
        "CREATE INDEX IF NOT EXISTS IX_Piece_Artist ON Piece(Artist);",
        "CREATE INDEX IF NOT EXISTS IX_Piece_Title ON Piece(Title);",
        "CREATE INDEX IF NOT EXISTS IX_Piece_IsNew ON Piece(IsNew);",
        "CREATE INDEX IF NOT EXISTS IX_Piece_FileName ON Piece(FileName);",
        "CREATE INDEX IF NOT EXISTS IX_Piece_Artist_Title ON Piece(Artist, Title);",
        "CREATE INDEX IF NOT EXISTS IX_ListFilter_ListId ON ListFilter(ListId);",
        // Composite indexes for fast playlist resolution
        "CREATE INDEX IF NOT EXISTS IX_ListFilter_ListId_HasTitle ON ListFilter(ListId, HasTitle, AudioHash);",
        "CREATE INDEX IF NOT EXISTS IX_ListFilter_ListId_HasArtist ON ListFilter(ListId, HasArtist, AudioHash);",
        "CREATE INDEX IF NOT EXISTS IX_Piece_AudioHash_Artist ON Piece(AudioHash, Artist);",
        // ApiToken table
        "CREATE TABLE IF NOT EXISTS ApiToken (ApiTokenId INTEGER PRIMARY KEY AUTOINCREMENT, AppUserId INTEGER NOT NULL, Token TEXT NOT NULL, DeviceName TEXT, Created TEXT NOT NULL DEFAULT (datetime('now')), LastUsed TEXT, IsActive INTEGER NOT NULL DEFAULT 1);",
        "CREATE UNIQUE INDEX IF NOT EXISTS IX_ApiToken_Token ON ApiToken(Token);",
        // Album art the user rejected with the trash button (never offered again for that song)
        // Session stamp for signing users out after admin changes
        "ALTER TABLE AppUser ADD COLUMN SecurityStamp TEXT;",
        // Saved Music: named snapshots of a user's home page selections
        "CREATE TABLE IF NOT EXISTS SavedMusic (SavedMusicId INTEGER PRIMARY KEY AUTOINCREMENT, AppUserId INTEGER NOT NULL, Name TEXT NOT NULL, Selections TEXT NOT NULL, Created TEXT NOT NULL);",
        "CREATE INDEX IF NOT EXISTS IX_SavedMusic_AppUserId ON SavedMusic(AppUserId);",
        // Saved Music sharing (lineage of an original and its copies)
        "ALTER TABLE SavedMusic ADD COLUMN IsShared INTEGER NOT NULL DEFAULT 0;",
        "ALTER TABLE SavedMusic ADD COLUMN SharedAt TEXT;",
        "ALTER TABLE SavedMusic ADD COLUMN ShareGroup TEXT;",
        "ALTER TABLE SavedMusic ADD COLUMN IsShareParent INTEGER NOT NULL DEFAULT 0;",
        "ALTER TABLE SavedMusic ADD COLUMN OwnerName TEXT;",
        "ALTER TABLE SavedMusic ADD COLUMN OriginalName TEXT;",
        "ALTER TABLE SavedMusic ADD COLUMN OriginalSelections TEXT;",
        "CREATE INDEX IF NOT EXISTS IX_SavedMusic_ShareGroup ON SavedMusic(ShareGroup);",
        "CREATE TABLE IF NOT EXISTS AlbumArtRejected (PieceId INTEGER NOT NULL, Url TEXT NOT NULL, Rejected TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (PieceId, Url));"
    };
    foreach (var sql in indexes)
    {
        try { db.Database.ExecuteSqlRaw(sql); } catch { }
    }

    // Build the PlaylistSong cache (denormalized ListId→PieceId for instant playlist queries)
    try { await PlaylistResolver.RebuildAll(db); } catch (Exception ex) { Console.WriteLine("PlaylistSong cache rebuild failed: " + ex.Message); }
}

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
    // The default HSTS value is 30 days. You may want to change this for production scenarios, see https://aka.ms/aspnetcore-hsts.
    app.UseHsts();
}

app.UseHttpsRedirection();
// The service worker script must never be served stale (browser or Cloudflare cache)
app.Use(async (ctx, next) =>
{
    if (ctx.Request.Path.Equals("/sw.js", StringComparison.OrdinalIgnoreCase))
        ctx.Response.OnStarting(() =>
        {
            ctx.Response.Headers.CacheControl = "no-cache, no-store, must-revalidate";
            return Task.CompletedTask;
        });
    await next();
});
app.UseRouting();

app.UseAuthentication();
// Log failed player / Saved Music / admin requests (see Models/ProblemLog.cs)
app.Use(ProblemLog.Middleware);
app.UseMiddleware<PIGv4.Models.ApiTokenAuthMiddleware>();
app.UseAuthorization();

app.MapStaticAssets();

app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}")
    .WithStaticAssets();

app.Run();
