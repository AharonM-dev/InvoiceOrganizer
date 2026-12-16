using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using API.Constants;
using API.DTOs;
using API.DTOs.Documents;
using API.DTOs.Ocr;
using API.DTOs.Periods;
using API.Entities;
using API.Services.Demo;
using API.Services.Extraction;
using API.Services.Periods;
using API.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace API.Tests.Integration;

/// <summary><c>POST api/account/demo</c>: a new, ready demo account per call (spec §4.6, G2-03, G4-04).</summary>
public class DemoAccountTests(DemoApiFactory factory) : IClassFixture<DemoApiFactory>
{
    private static readonly string AssetsPath = Path.Combine(AppContext.BaseDirectory, "DemoAssets");

    [Fact]
    public async Task Demo_creates_a_signed_in_account_with_ready_data()
    {
        var (user, client) = await factory.CreateDemoAsync();

        Assert.EndsWith("@demo.invalid", user.Email);
        Assert.Equal(DemoAccountService.Username, user.Username);

        // The token works, and ends before the account (24 hours), not in 7 days: early by the clock skew that
        // validation allows, so it is never accepted once the cleanup may delete the account.
        var profile = await client.GetFromJsonAsync<ProfileDto>("/api/account/profile");
        Assert.Equal(user.Id, profile!.Id);
        Assert.True(profile.IsDemo);
        var stored = await factory.WithDbAsync(db => db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id));
        Assert.True(stored.IsDemo);
        var expires = new JwtSecurityTokenHandler().ReadJwtToken(user.Token).ValidTo;
        Assert.Equal(TimeSpan.FromMinutes(5), TokenValidationParameters.DefaultClockSkew);
        Assert.Equal(stored.CreatedAt!.Value.AddHours(24) - TokenValidationParameters.DefaultClockSkew, expires, TimeSpan.FromSeconds(2));

        // Three months of approved history: the current month and the two before it.
        var periods = (await client.GetFromJsonAsync<List<PeriodDto>>("/api/periods"))!;
        Assert.Equal(3, periods.Count);
        Assert.All(periods, p => Assert.True(p.InvoiceCount > 0));
        Assert.Equal(DemoAccountService.InvoiceCount, periods.Sum(p => p.InvoiceCount));

        // The previous period is exported and not sent, with nothing changed since.
        var previous = periods[1];
        Assert.Equal(PeriodState.AwaitingSend, previous.State);
        Assert.False(previous.Changed);
        Assert.NotNull(previous.ExportedAt);
        Assert.Null(previous.SentAt);
        // Exported a few days before this period started, not by the visitor today (B7).
        Assert.Equal(DemoAccountService.ExportedAtFor(DateOnly.FromDateTime(DateTime.Now), stored.ReportingPeriod, TimeZoneInfo.Local),
            previous.ExportedAt!.Value, TimeSpan.FromSeconds(1));
        Assert.Equal(PeriodState.Ready, periods[2].State);

        // Three documents waiting for review; one has check codes.
        var waiting = (await client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;
        Assert.Equal(3, waiting.Count);
        Assert.All(waiting, w => Assert.Equal(WaitingStatus.ToReview, w.Status));
        Assert.All(waiting, w => Assert.NotNull(w.SupplierName));
        var flagged = Assert.Single(waiting, w => w.CheckCount > 0);
        Assert.Equal([CheckCodes.LinesVsSubtotal, CheckCodes.TaxIdCheckDigit], flagged.Checks.Select(c => c.Code).Order());

        // Ending the demo needs no typed email (D-30, jj).
        var end = await client.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/account") { Content = JsonContent.Create(new { }) });
        Assert.Equal(HttpStatusCode.NoContent, end.StatusCode);
        Assert.False(await factory.WithDbAsync(db => db.Users.AnyAsync(u => u.Id == user.Id)));
        Assert.Equal(3, waiting.Select(w => w.SupplierName).Distinct().Count());
    }

    [Fact]
    public async Task Each_demo_file_is_served_and_gives_its_draft_when_read_again()
    {
        var (_, client) = await factory.CreateDemoAsync();
        var waiting = (await client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;

        foreach (var item in waiting)
        {
            var file = await client.GetByteArrayAsync($"/api/documents/{item.Id}/file");
            var draft = await client.GetFromJsonAsync<ExtractedData>($"/api/ocr/draft/{item.Id}");

            // What the Fake extractor would read from this file is the draft the seed stored.
            var reread = FakeInvoiceExtractor.DraftFor(FakeInvoiceExtractor.ScenarioFor(file), DateOnly.FromDateTime(DateTime.Now));
            Assert.Equal(reread.InvoiceNumber, draft!.InvoiceNumber);
            Assert.Equal(reread.SupplierName, draft.SupplierName);
            Assert.Equal(reread.Total, draft.Total);
            Assert.Equal(item.Id, draft.UploadedDocumentId);
        }
    }

    [Fact]
    public void The_demo_files_cover_the_three_Fake_drafts()
    {
        var scenarios = DemoAccountService.WaitingDocuments
            .Select(d => FakeInvoiceExtractor.ScenarioFor(File.ReadAllBytes(Path.Combine(AssetsPath, d.File))))
            .ToList();

        Assert.Equal(Enum.GetValues<FakeScenario>().Order(), scenarios.Order());
        Assert.All(DemoAccountService.WaitingDocuments, d => Assert.Equal(".png", Path.GetExtension(d.File)));
    }

    [Fact]
    public async Task Two_demo_calls_give_two_separate_users()
    {
        var (first, firstClient) = await factory.CreateDemoAsync();
        var (second, secondClient) = await factory.CreateDemoAsync();

        Assert.NotEqual(first.Id, second.Id);
        Assert.NotEqual(first.Email, second.Email);

        var firstWaiting = (await firstClient.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;
        var secondWaiting = (await secondClient.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;
        Assert.Empty(firstWaiting.Select(w => w.Id).Intersect(secondWaiting.Select(w => w.Id)));

        // Neither sees the other's documents, invoices or suppliers.
        foreach (var item in firstWaiting)
        {
            Assert.Equal(HttpStatusCode.NotFound, (await secondClient.GetAsync($"/api/documents/{item.Id}/file")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await secondClient.GetAsync($"/api/ocr/draft/{item.Id}")).StatusCode);
        }
        var firstInvoice = await factory.WithDbAsync(db => db.Invoices.Where(i => i.UserId == first.Id).Select(i => i.Id).FirstAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await secondClient.GetAsync($"/api/invoices/{firstInvoice}")).StatusCode);

        var counts = await factory.WithDbAsync(async db => (
            await db.Invoices.CountAsync(i => i.UserId == first.Id),
            await db.Invoices.CountAsync(i => i.UserId == second.Id)));
        Assert.Equal((DemoAccountService.InvoiceCount, DemoAccountService.InvoiceCount), counts);
    }

    [Fact]
    public async Task The_seeded_export_has_the_same_rows_as_a_real_export_of_the_same_invoices()
    {
        var (user, client) = await factory.CreateDemoAsync();
        Task<ReportingPeriod> RecordAsync() => factory.WithDbAsync(db => db.ReportingPeriods.AsNoTracking()
            .Include(r => r.ExportedInvoices).SingleAsync(r => r.UserId == user.Id));
        static (int, decimal, decimal)[] Rows(ReportingPeriod record) =>
            record.ExportedInvoices.Select(e => (e.InvoiceId, e.Total, e.Vat)).Order().ToArray();

        var seeded = await RecordAsync();
        Assert.NotEmpty(seeded.ExportedInvoices);

        // Exported again through the API, twice: the rows are replaced each time, never added to.
        for (var i = 0; i < 2; i++)
        {
            var export = await client.PostAsync($"/api/periods/{seeded.Start:yyyy-MM-dd}/export", null);
            Assert.Equal(HttpStatusCode.OK, export.StatusCode);
            Assert.Equal(Rows(seeded), Rows(await RecordAsync()));
        }
    }

    [Fact]
    public async Task A_demo_user_can_save_a_waiting_document()
    {
        var (_, client) = await factory.CreateDemoAsync();
        var waiting = (await client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;
        var clean = waiting.First(w => w.CheckCount == 0);

        // The demo suppliers include the clean drafts' suppliers, so the first save works (no 400).
        var draft = (await client.GetFromJsonAsync<ExtractedData>($"/api/ocr/draft/{clean.Id}"))!;
        var suppliers = (await client.GetFromJsonAsync<List<SupplierDto>>("/api/suppliers"))!;
        var categories = (await client.GetFromJsonAsync<List<CategoryDto>>("/api/categories"))!;
        draft.SupplierId = suppliers.Single(s => s.TaxId == draft.SupplierTaxId).Id;
        draft.Items.ForEach(i => i.CategoryId = categories.First().Id);

        var save = await client.PostAsJsonAsync("/api/ocr/validate", draft);
        Assert.True(save.IsSuccessStatusCode, await save.Content.ReadAsStringAsync());
        Assert.Equal(2, (await client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!.Count);
    }
}

/// <summary>
/// The seed's dates on the first day of a month and on 1 January (never in the future, previous period right), and its
/// waiting drafts' dates early and late in a month (T-8 j).
/// </summary>
public class DemoSeedDateTests
{
    // Fixed and in the future: tokens are checked against the real clock, and an invoice's UpdatedAt (real clock)
    // must stay before the export's time (this clock). 1 March follows a short February; 1 January a year end.
    [Theory]
    [InlineData("2099-03-01")]
    [InlineData("2100-01-01")]
    public async Task Seed_dates_on_the_first_day(string day)
    {
        var today = DateOnly.Parse(day);
        var now = new DateTimeOffset(today.ToDateTime(new TimeOnly(9, 30)), TimeSpan.Zero);
        using var factory = new DemoApiFactory(time: new FixedTimeProvider(now));

        var (user, client) = await factory.CreateDemoAsync();

        var invoices = await factory.WithDbAsync(db => db.Invoices.AsNoTracking().Where(i => i.UserId == user.Id).ToListAsync());
        Assert.All(invoices, i => Assert.True(i.InvoiceDate <= today, $"{i.InvoiceDate} is after {today}"));
        var months = invoices.Select(i => new DateOnly(i.InvoiceDate.Year, i.InvoiceDate.Month, 1)).Distinct().Order().ToList();
        Assert.Equal([today.AddMonths(-2), today.AddMonths(-1), today], months);
        Assert.Contains(invoices, i => i.InvoiceDate == today); // the current month has started today

        // The exported period is the previous month: December of the year before on 1 January.
        var record = await factory.WithDbAsync(db => db.ReportingPeriods.AsNoTracking().SingleAsync(r => r.UserId == user.Id));
        Assert.Equal((today.AddMonths(-1), today.AddDays(-1)), (record.Start, record.End));

        var periods = (await client.GetFromJsonAsync<List<PeriodDto>>("/api/periods"))!;
        Assert.Equal(today, periods[0].Start);
        Assert.Equal((PeriodState.AwaitingSend, false), (periods[1].State, periods[1].Changed));

        // Waiting drafts are never in the future, and never before the current period (T-8 j): on its first day,
        // that is today.
        var waiting = (await client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;
        Assert.Equal(3, waiting.Count);
        Assert.All(waiting, w => Assert.Equal(today, w.Date));
    }

    [Fact]
    public async Task On_the_3rd_the_waiting_drafts_move_into_the_current_period_and_the_export_stays_unchanged()
    {
        var today = new DateOnly(2099, 5, 3);
        using var factory = new DemoApiFactory(time: new FixedTimeProvider(new DateTimeOffset(today.ToDateTime(new TimeOnly(9, 30)), TimeSpan.Zero)));
        var (_, client) = await factory.CreateDemoAsync();

        // The Fake dates (3, 6 and 10 days back) all fall in April, which the seed exported.
        var waiting = (await client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;
        Assert.Equal(3, waiting.Count);
        Assert.All(waiting, w => Assert.Equal(new DateOnly(2099, 5, 1), w.Date));
        var clean = waiting.First(w => w.CheckCount == 0);

        // The stored draft carries the same date, and its checks were run on it.
        var draft = (await client.GetFromJsonAsync<ExtractedData>($"/api/ocr/draft/{clean.Id}"))!;
        Assert.Equal(new DateOnly(2099, 5, 1), draft.InvoiceDate);
        Assert.Empty(draft.Warnings);

        // Approving it adds to May, so April stays "exported, not sent", not "changed since the export".
        var suppliers = (await client.GetFromJsonAsync<List<SupplierDto>>("/api/suppliers"))!;
        var categories = (await client.GetFromJsonAsync<List<CategoryDto>>("/api/categories"))!;
        draft.SupplierId = suppliers.Single(s => s.TaxId == draft.SupplierTaxId).Id;
        draft.Items.ForEach(i => i.CategoryId = categories.First().Id);
        var save = await client.PostAsJsonAsync("/api/ocr/validate", draft);
        Assert.True(save.IsSuccessStatusCode, await save.Content.ReadAsStringAsync());

        var april = (await client.GetFromJsonAsync<List<PeriodDto>>("/api/periods"))!.Single(p => p.Start == new DateOnly(2099, 4, 1));
        Assert.Equal((PeriodState.AwaitingSend, false), (april.State, april.Changed));
    }

    [Fact]
    public async Task On_the_20th_the_waiting_drafts_keep_the_fake_dates()
    {
        var today = new DateOnly(2099, 5, 20);
        using var factory = new DemoApiFactory(time: new FixedTimeProvider(new DateTimeOffset(today.ToDateTime(new TimeOnly(9, 30)), TimeSpan.Zero)));
        var (_, client) = await factory.CreateDemoAsync();

        var waiting = (await client.GetFromJsonAsync<List<WaitingItemDto>>("/api/documents/waiting"))!;

        Assert.Equal([today.AddDays(-10), today.AddDays(-6), today.AddDays(-3)], waiting.Select(w => w.Date).Order());
    }

    [Theory]
    [InlineData("2099-05-03", ReportingPeriodLength.Month, "2099-04-23", "2099-05-01")]       // before the month: moved
    [InlineData("2099-05-20", ReportingPeriodLength.Month, "2099-05-10", "2099-05-10")]       // in it: kept
    [InlineData("2099-05-03", ReportingPeriodLength.TwoMonths, "2099-04-23", "2099-05-01")]   // May–June starts on 1 May
    [InlineData("2099-04-03", ReportingPeriodLength.TwoMonths, "2099-03-24", "2099-03-24")]   // March–April holds it
    [InlineData("2099-03-03", ReportingPeriodLength.TwoMonths, "2099-02-21", "2099-03-01")]   // January–February is behind
    public void A_draft_date_before_the_current_period_moves_to_its_first_day(string today, ReportingPeriodLength length,
        string extracted, string expected)
    {
        Assert.Equal(DateOnly.Parse(expected),
            DemoAccountService.DraftDateFor(DateOnly.Parse(extracted), DateOnly.Parse(today), length));
    }

    [Fact]
    public void A_draft_with_no_date_keeps_none()
    {
        Assert.Null(DemoAccountService.DraftDateFor(null, new DateOnly(2099, 5, 3), ReportingPeriodLength.Month));
    }
}

/// <summary>The rate limit on the demo endpoint: 429 past the limit, and it resets after the window.</summary>
public class DemoRateLimitTests
{
    [Fact]
    public async Task Demo_is_rate_limited_and_resets()
    {
        // A fixed window starts with the first demo call; it is long enough for three warm calls.
        using var factory = new DemoApiFactory(new Dictionary<string, string?>
        {
            ["Demo:RateLimitPermits"] = "2",
            ["Demo:RateLimitWindow"] = "00:00:08",
        });
        await factory.RegisterUserAsync("warm-up"); // the first request of a host is slow; keep it out of the window
        var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/account/demo", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/account/demo", null)).StatusCode);
        var rejected = await client.PostAsync("/api/account/demo", null);

        Assert.Equal(HttpStatusCode.TooManyRequests, rejected.StatusCode);
        var problem = await rejected.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>();
        Assert.Equal(429, problem!.Status);
        Assert.Equal(2, await factory.WithDbAsync(db => db.Users.CountAsync(u => u.IsDemo))); // a rejected call creates nothing

        // After the window (Retry-After says when) the endpoint works again.
        var retryAfter = rejected.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(8);
        Assert.InRange(retryAfter, TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(8));
        await Task.Delay(retryAfter + TimeSpan.FromSeconds(0.5));
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/account/demo", null)).StatusCode);
    }
}
