using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using MySqlConnector;
using Serilog;

var builder = WebApplication.CreateBuilder(args);

builder.Host.UseSerilog((ctx, cfg) => cfg
    .MinimumLevel.Override("System.Net.Http.HttpClient", Serilog.Events.LogEventLevel.Warning)
    .WriteTo.Console());

var dbConnectionString = new MySqlConnectionStringBuilder(builder.Configuration.GetConnectionString("Default"))
{
    GuidFormat = MySqlGuidFormat.None   // read char(36) columns as plain text
}.ConnectionString;

builder.Services.AddScoped(_ => new MySqlConnection(dbConnectionString));
builder.Services.AddSingleton<TokenService>();

var jwtKey = builder.Configuration["Jwt:Key"] ?? throw new InvalidOperationException("Jwt:Key is missing");

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = "socioflow",
            ValidateAudience = true,
            ValidAudience = "socioflow-web",
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30),
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Convert.FromBase64String(jwtKey)),
            NameClaimType = "sub",
            RoleClaimType = "role"
        };
        o.Events = new JwtBearerEvents
        {
            OnMessageReceived = ctx =>
            {
                // API keys are handled by their own scheme
                if (ctx.Request.Headers.Authorization.ToString().StartsWith("Bearer sk_")) ctx.NoResult();
                else ctx.Token = ctx.Request.Cookies["access_token"];
                return Task.CompletedTask;
            }
        };
    })
    // short-lived cookie that only carries Google's answer to our callback
    .AddCookie("External", o =>
    {
        o.Cookie.Name = "sf_external";
        o.Cookie.HttpOnly = true;
        o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
        o.Cookie.SameSite = SameSiteMode.Lax;
        o.ExpireTimeSpan = TimeSpan.FromMinutes(5);
    })
    .AddGoogle("Google", o =>
    {
        o.ClientId = builder.Configuration["Google:ClientId"]!;
        o.ClientSecret = builder.Configuration["Google:ClientSecret"]!;
        o.SignInScheme = "External";
        o.CallbackPath = "/signin-google";
        o.CorrelationCookie.SameSite = SameSiteMode.Lax;
        o.ClaimActions.MapJsonKey("email_verified", "email_verified");
    });
builder.Services.AddAuthentication()
    .AddScheme<AuthenticationSchemeOptions, ApiKeyHandler>(ApiKeyHandler.SchemeName, null);

// routes marked "UserOrKey" accept a login cookie or an API key
builder.Services.AddAuthorization(o => o.AddPolicy("UserOrKey", p => p
    .AddAuthenticationSchemes(JwtBearerDefaults.AuthenticationScheme, ApiKeyHandler.SchemeName)
    .RequireAuthenticatedUser()));

builder.Services.AddOpenApi();

builder.Services.AddSingleton<TokenProtector>();
builder.Services.AddSingleton<EmailSender>();

// social providers: add one line here for each new app
builder.Services.AddSingleton<MetaGraph>();
builder.Services.AddSingleton<FacebookProvider>();
builder.Services.AddSingleton<ISocialProvider>(s => s.GetRequiredService<FacebookProvider>());
builder.Services.AddSingleton<IConnectProvider>(s => s.GetRequiredService<FacebookProvider>());
builder.Services.AddSingleton<ISocialProvider, InstagramProvider>();
builder.Services.AddHttpClient("meta", c =>
{
    c.BaseAddress = new Uri("https://graph.facebook.com/");
    c.Timeout = TimeSpan.FromMinutes(15);
});

builder.Services.AddHttpClient("drive");
builder.Services.AddSingleton<IMediaStore, DriveMediaStore>();
builder.Services.AddSingleton<MediaLinks>();
builder.Services.AddHostedService<MediaCleanup>();
if (builder.Environment.IsDevelopment())
    builder.Services.AddHostedService<DevTunnel>();

builder.Services.AddSingleton<PostQueue>();
builder.Services.AddHostedService<PostWorker>();

builder.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(
    o => o.MultipartBodyLengthLimit = 5L * 1024 * 1024 * 1024 + 32L * 1024 * 1024);

builder.Services.AddSingleton<YouTubeProvider>();
builder.Services.AddSingleton<ISocialProvider>(s => s.GetRequiredService<YouTubeProvider>());
builder.Services.AddSingleton<IConnectProvider>(s => s.GetRequiredService<YouTubeProvider>());

builder.AddHardening();

var app = builder.Build();

if (app.Environment.IsProduction() && string.IsNullOrWhiteSpace(app.Configuration["Smtp:Host"]))
    throw new InvalidOperationException("Smtp:Host must be configured in Production.");

app.UseHardening();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwaggerUI(o => o.SwaggerEndpoint("/openapi/v1.json", "Publishr"));
}

app.UseSerilogRequestLogging();
app.UseHttpsRedirection();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/health/db", async (MySqlConnection db) =>
    Results.Ok(new { tables = await Dapper.SqlMapper.QueryAsync<string>(
        db, "sp_health_show_tables", commandType: System.Data.CommandType.StoredProcedure) }));

app.MapAuthEndpoints();

app.MapAuthSecurityEndpoints();

app.MapLogoutAll();

app.MapSocialEndpoints();

app.MapPostEndpoints();

app.MapPostExtras();

app.MapApiKeyEndpoints();

app.MapMediaEndpoints();

app.MapDocsFeedbackEndpoints();

app.Run();
