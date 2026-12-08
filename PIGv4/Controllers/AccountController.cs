using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using PIGv4.Models;

namespace PIGv4.Controllers;

public class AccountController : Controller
{
    private readonly PigContext _context;

    public AccountController(PigContext context) => _context = context;

    [AllowAnonymous]
    public async Task<IActionResult> Login(string? returnUrl = null)
    {
        // If no users exist, redirect to setup
        if (!await _context.AppUser.AnyAsync())
            return RedirectToAction("Setup");
        
        ViewBag.ReturnUrl = returnUrl;
        return View();
    }

    [AllowAnonymous]
    public async Task<IActionResult> Setup()
    {
        // Only allow setup if no users exist
        if (await _context.AppUser.AnyAsync())
            return RedirectToAction("Login");
        return View();
    }

    [AllowAnonymous]
    [HttpPost]
    public async Task<IActionResult> Setup(string username, string password, string confirmPassword)
    {
        if (await _context.AppUser.AnyAsync())
            return RedirectToAction("Login");

        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
        {
            ViewBag.Error = "Username and password required.";
            return View();
        }

        if (password != confirmPassword)
        {
            ViewBag.Error = "Passwords do not match.";
            return View();
        }
        var problem = PasswordService.Validate(password);
        if (problem != null)
        {
            ViewBag.Error = problem;
            return View();
        }

        var admin = new AppUser
        {
            Username = username.Trim(),
            PasswordHash = PasswordService.Hash(password),
            DisplayName = username.Trim(),
            Role = "Admin",
            IsApproved = true,
            IsActive = true,
            SecurityStamp = PasswordService.NewStamp()
        };

        _context.AppUser.Add(admin);
        await _context.SaveChangesAsync();

        // Auto-login the new admin
        var claims = new List<Claim>
        {
            new(ClaimTypes.Name, admin.Username),
            new(ClaimTypes.Role, admin.Role),
            new("DisplayName", admin.DisplayName ?? admin.Username),
            new("UserId", admin.AppUserId.ToString()),
            new("Stamp", admin.SecurityStamp!)
        };
        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        await HttpContext.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(identity),
            new AuthenticationProperties { IsPersistent = true, ExpiresUtc = DateTimeOffset.UtcNow.AddDays(30) });

        return Redirect("/");
    }

    [AllowAnonymous]
    [HttpPost]
    public async Task<IActionResult> Login(string username, string password, string? returnUrl)
    {
        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
        {
            ViewBag.Error = "Username and password required.";
            return View();
        }

        var user = await _context.AppUser.FirstOrDefaultAsync(u => u.Username == username.Trim());
        if (user == null || !PasswordService.Verify(password, user.PasswordHash, out var needsRehash))
        {
            ViewBag.Error = "Invalid username or password.";
            return View();
        }

        if (!user.IsApproved)
        {
            ViewBag.Error = "Your account is pending admin approval.";
            return View();
        }

        if (!user.IsActive)
        {
            ViewBag.Error = "Your account has been deactivated.";
            return View();
        }

        user.LastLogin = DateTime.Now;
        if (needsRehash) user.PasswordHash = PasswordService.Hash(password);
        user.SecurityStamp ??= PasswordService.NewStamp();
        await _context.SaveChangesAsync();

        var claims = new List<Claim>
        {
            new(ClaimTypes.Name, user.Username),
            new(ClaimTypes.Role, user.Role),
            new("DisplayName", user.DisplayName ?? user.Username),
            new("UserId", user.AppUserId.ToString()),
            new("Stamp", user.SecurityStamp)
        };

        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        await HttpContext.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(identity),
            new AuthenticationProperties { IsPersistent = true, ExpiresUtc = DateTimeOffset.UtcNow.AddDays(30) });

        // Only redirect within this site (stops ?returnUrl=https://evil.example)
        return LocalRedirect(Url.IsLocalUrl(returnUrl) ? returnUrl! : "/");
    }

    [AllowAnonymous]
    public IActionResult Register() => View();

    [AllowAnonymous]
    [HttpPost]
    public async Task<IActionResult> Register(string username, string password, string? displayName)
    {
        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
        {
            ViewBag.Error = "Username and password required.";
            return View();
        }
        var problem = PasswordService.Validate(password);
        if (problem != null)
        {
            ViewBag.Error = problem;
            return View();
        }

        var exists = await _context.AppUser.AnyAsync(u => u.Username == username.Trim());
        if (exists)
        {
            ViewBag.Error = "Username already taken.";
            return View();
        }

        var user = new AppUser
        {
            Username = username.Trim(),
            PasswordHash = PasswordService.Hash(password),
            DisplayName = displayName?.Trim(),
            Role = "User",
            IsApproved = false,
            IsActive = true
        };

        _context.AppUser.Add(user);
        await _context.SaveChangesAsync();

        ViewBag.Success = "Account created! Waiting for admin approval.";
        return View();
    }

    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return RedirectToAction("Login");
    }

    // Admin panel for user management
    [Authorize(Roles = "Admin")]
    public IActionResult Users() => View(); // rows load from /UserAdmin/List
}
