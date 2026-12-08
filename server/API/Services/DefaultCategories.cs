using API.Entities;

namespace API.Services;

/// <summary>
/// Starter categories every new account gets at registration, so the first
/// invoice can be saved without visiting settings. Existing users are not backfilled.
/// </summary>
public static class DefaultCategories
{
    public static readonly IReadOnlyList<string> Names =
    [
        "מזון ושתייה",
        "ציוד משרדי",
        "דלק ותחבורה",
        "תחזוקה ותיקונים",
        "תוכנה ומנויים",
        "שירותים מקצועיים",
        "אחר",
    ];

    /// <summary>Builds unsaved categories owned by <paramref name="user"/>.</summary>
    public static IEnumerable<Category> For(Users user) =>
        Names.Select(name => new Category { Name = name, UserId = user.Id, User = user });
}
