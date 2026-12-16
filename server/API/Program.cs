using API.Data;
using API.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using System.Text;
using API.Services.Extraction;
using API.Hubs;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Diagnostics;
using System.Security.Authentication;
using System.Security.Claims;
using API.Services.Demo;
using API.Services.Invoices;
using Microsoft.AspNetCore.Mvc;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AppDbContext>(opt =>
{
    opt.UseSqlite(builder.Configuration.GetConnectionString("DefaultConnection"));
});

// Invoice extraction provider: Extraction:Provider = Fake (default) | Gemini.
builder.Services.AddInvoiceExtraction(builder.Configuration);

// The allocation-number schedule (spec §5.2a): dated thresholds, read by the invoice checks.
builder.Services.Configure<AllocationNumberOptions>(builder.Configuration.GetSection(AllocationNumberOptions.SectionName));

builder.Services.AddScoped<CategoryAuthorization>();
builder.Services.AddScoped<SupplierResolver>();

builder.Services.AddScoped<ITokenService, TokenService>();

// Demo accounts: POST api/account/demo with its rate limit, and the job that deletes them after 24 hours.
builder.Services.AddDemoAccounts(builder.Configuration);

builder.Services.AddSingleton<IBackgroundTaskQueue>(ctx => new BackgroundTaskQueue(100));
builder.Services.AddSingleton<OcrWorker>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<OcrWorker>());

// Malformed JSON yields a generic "The input was not valid." instead of serializer internals.
builder.Services.AddControllers()
    .AddJsonOptions(o => o.AllowInputFormatterExceptionMessages = false);
builder.Services.AddSignalR();

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        var tokenKey = builder.Configuration["TokenKey"]
            ?? throw new Exception("TokenKey not found in configuration. Please set TokenKey in appsettings.json or as an environment variable.");
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(tokenKey)),
            ValidateIssuer = false,
            ValidateAudience = false
        };
        options.Events = new Microsoft.AspNetCore.Authentication.JwtBearer.JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                var accessToken = context.Request.Query["access_token"];
                var path = context.HttpContext.Request.Path;
                if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/hubs"))
                    context.Token = accessToken;
                return Task.CompletedTask;
            },
            // A valid token of a deleted account (a demo account after cleanup, or after DELETE api/account)
            // is a 401, not a request that fails later on a missing user.
            OnTokenValidated = async context =>
            {
                var userId = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                var db = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
                if (string.IsNullOrEmpty(userId) || !await db.Users.AnyAsync(u => u.Id == userId, context.HttpContext.RequestAborted))
                    context.Fail("The account no longer exists.");
            }
        };
    });

builder.Services.AddAuthorization();

builder.Services.AddCors(options =>
{
    options.AddPolicy("AngularPolicy", policy =>
    {
        policy.WithOrigins("http://localhost:4200")
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials();
    });
});

var app = builder.Build();

// Before the seeder or any request writes: readers and a writer stop blocking each other (T-8 ee).
await SqliteConnectionSetup.UseWriteAheadLogAsync(app.Services);

if (app.Environment.IsDevelopment())
{
    await DevSeeder.SeedAsync(app.Services);
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseExceptionHandler(errorApp =>
{
    errorApp.Run(async context =>
    {
        var exception = context.Features.Get<IExceptionHandlerFeature>()?.Error;

        // Never expose exception details to the client; they are logged by the middleware.
        var problem = exception is AuthenticationException or UnauthorizedAccessException
            ? new ProblemDetails
            {
                Status = StatusCodes.Status401Unauthorized,
                Title = "Unauthorized",
                Detail = "נדרשת התחברות מחדש."
            }
            : new ProblemDetails
            {
                Status = StatusCodes.Status500InternalServerError,
                Title = "An unexpected error occurred.",
                Detail = "אירעה שגיאה לא צפויה. נסה שוב מאוחר יותר."
            };

        context.Response.StatusCode = problem.Status!.Value;
        await context.Response.WriteAsJsonAsync(problem, options: null, contentType: "application/problem+json");
    });
});

app.UseCors("AngularPolicy");

app.UseRateLimiter();

app.UseHttpsRedirection();

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHub<OcrHub>("/hubs/ocr");

app.Run();
