using API.Entities;
using API.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace API.Data;

/// <summary>Dev-only demo account, read from the <c>SeedUser</c> section of appsettings.Development.json.</summary>
public class SeedUserOptions
{
    public const string SectionName = "SeedUser";

    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
}

/// <summary>
/// Creates a demo user for local development, so the app can be tried right after cloning:
/// the default categories, a few fictitious suppliers (one matches the Fake extraction provider,
/// so the first upload can be saved straight away), a monthly budget and some demo invoices
/// over the last months, so the dashboard and reports are not empty.
/// Idempotent: if the user already exists, nothing is changed.
/// Called from Program.cs only when the environment is Development.
/// </summary>
public static class DevSeeder
{
    private const decimal MonthlyBudget = 3000m;
    private const int DemoInvoiceCount = 12;
    private const int DemoMonths = 4;

    // Fictitious suppliers; every tax id has a valid Israeli check digit.
    // The first two are the suppliers FakeInvoiceExtractor's two clean scenarios return.
    private static readonly (string Name, string TaxId)[] Suppliers =
    [
        ("ספק לדוגמה בע״מ", "999999998"),
        ("משרדיה לדוגמה בע״מ", "517654323"),
        ("דלק בדיקה בע״מ", "518881115"),
    ];

    /// <summary>Israeli VAT rate, used only to give the demo invoices realistic printed totals.</summary>
    private const decimal DemoVatRate = 0.18m;

    /// <summary>Payment terms for the demo invoices (שוטף + 30).</summary>
    private const int DemoPaymentDays = 30;

    private static readonly (string Name, decimal UnitPrice, string Category)[] DemoItems =
    [
        ("מנוי חודשי לתוכנה (הדגמה)", 120.00m, "תוכנה ומנויים"),
        ("שעת ייעוץ טכני (הדגמה)", 250.00m, "שירותים מקצועיים"),
        ("נייר מדפסת A4, חבילה (הדגמה)", 22.50m, "ציוד משרדי"),
        ("תדלוק (הדגמה)", 310.00m, "דלק ותחבורה"),
        ("כיבוד למשרד (הדגמה)", 85.90m, "מזון ושתייה"),
        ("תיקון מזגן (הדגמה)", 420.00m, "תחזוקה ותיקונים"),
    ];

    public static async Task SeedAsync(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var config = scope.ServiceProvider.GetRequiredService<IConfiguration>();
        var logger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger(typeof(DevSeeder));
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var time = scope.ServiceProvider.GetRequiredService<TimeProvider>();

        var options = config.GetSection(SeedUserOptions.SectionName).Get<SeedUserOptions>();
        if (options is null || string.IsNullOrWhiteSpace(options.Email) || string.IsNullOrWhiteSpace(options.Password))
        {
            logger.LogInformation("No SeedUser configured; skipping the dev seed.");
            return;
        }

        if ((await db.Database.GetPendingMigrationsAsync()).Any())
        {
            logger.LogWarning("The database has pending migrations; skipping the dev seed. Run: dotnet ef database update");
            return;
        }

        var today = DateOnly.FromDateTime(time.GetLocalNow().DateTime);
        if (await SeedUserAsync(db, options, today))
            logger.LogInformation("Dev seed: created demo user {Email}.", options.Email);
    }

    /// <summary>Returns false (and changes nothing) when the user already exists.</summary>
    public static async Task<bool> SeedUserAsync(AppDbContext db, SeedUserOptions options, DateOnly today)
    {
        // Same normalization as AccountController, so the user can log in with the configured email.
        var email = options.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.Email == email))
            return false;

        var user = new Users
        {
            Username = string.IsNullOrWhiteSpace(options.Username) ? "Demo" : options.Username.Trim(),
            Email = email,
            MonthlyBudget = MonthlyBudget,
        };
        user.PasswordHash = new PasswordHasher<Users>().HashPassword(user, options.Password);

        var categories = DefaultCategories.For(user).ToList();
        var suppliers = DemoSuppliers(user);

        db.Users.Add(user);
        db.Categories.AddRange(categories);
        db.Suppliers.AddRange(suppliers);
        db.Invoices.AddRange(DemoInvoices(user, suppliers, categories, today, DemoInvoiceCount, DemoMonths));
        await db.SaveChangesAsync();
        return true;
    }

    /// <summary>The fictitious suppliers, for a new user. Shared with the demo accounts (Services/Demo).</summary>
    public static List<Supplier> DemoSuppliers(Users user) => Suppliers
        .Select(s => new Supplier
        {
            Name = s.Name,
            TaxId = s.TaxId,
            DealerType = DealerType.Company,
            UserId = user.Id,
            User = user,
        })
        .ToList();

    /// <summary>
    /// <paramref name="count"/> clearly fictitious, approved invoices spread over the last <paramref name="months"/>
    /// months (current month included), never in the future. <paramref name="categories"/> must hold the default
    /// categories. Shared with the demo accounts (Services/Demo).
    /// </summary>
    public static IEnumerable<Invoice> DemoInvoices(Users user, List<Supplier> suppliers, List<Category> categories,
        DateOnly today, int count, int months)
    {
        var random = new Random(42); // fixed seed: the same demo data on every fresh database
        var categoryByName = categories.ToDictionary(c => c.Name);
        var firstOfThisMonth = new DateOnly(today.Year, today.Month, 1);

        for (var i = 0; i < count; i++)
        {
            var monthsAgo = i % months;
            var monthStart = firstOfThisMonth.AddMonths(-monthsAgo);
            var lastDay = monthsAgo == 0 ? today.Day : 28;
            var date = monthStart.AddDays(random.Next(0, lastDay));

            var invoice = new Invoice
            {
                InvoiceNumber = $"DEMO-{i + 1:000}",
                InvoiceDate = date,
                UserId = user.Id,
                User = user,
                Supplier = suppliers[i % suppliers.Count],
                Status = InvoiceStatus.Approved,
                DocumentType = DocumentType.TaxInvoice,
                Currency = Invoice.DefaultCurrency,
                DueDate = date.AddDays(DemoPaymentDays),
            };

            var lineCount = random.Next(1, 4);
            for (var line = 0; line < lineCount; line++)
            {
                var (name, unitPrice, category) = DemoItems[(i + line * 2) % DemoItems.Length];
                invoice.Items.Add(new InvoiceItem
                {
                    Name = name,
                    // ±30% so the months do not all look the same.
                    Price = Math.Round(unitPrice * (decimal)(0.7 + random.NextDouble() * 0.6), 2),
                    Quantity = random.Next(1, 4),
                    Category = categoryByName[category],
                });
            }

            // Reports group by the invoice's category, so the demo invoice takes its first line's.
            invoice.Category = invoice.Items.First().Category;

            // The demo lines are pre-VAT, so the printed amounts are: lines + 18% VAT.
            invoice.ReCalculateItemsTotal();
            invoice.Subtotal = invoice.ItemsTotal;
            invoice.VatAmount = Math.Round(invoice.ItemsTotal * DemoVatRate, 2, MidpointRounding.AwayFromZero);
            invoice.Total = invoice.Subtotal + invoice.VatAmount;
            invoice.IsPaid = invoice.DueDate < today;
            yield return invoice;
        }
    }
}
