using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using MySqlConnector;
using Serilog;

var builder = WebApplication.CreateBuilder(args);

builder.Host.UseSerilog((ctx, cfg) => cfg.WriteTo.Console());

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
                ctx.Token = ctx.Request.Cookies["access_token"];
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
builder.Services.AddAuthorization();

builder.Services.AddOpenApi();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwaggerUI(o => o.SwaggerEndpoint("/openapi/v1.json", "SocioFlow"));
}

app.UseSerilogRequestLogging();
app.UseHttpsRedirection();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/health/db", async (MySqlConnection db) =>
    Results.Ok(new { tables = await Dapper.SqlMapper.QueryAsync<string>(
        db, "sp_health_show_tables", commandType: System.Data.CommandType.StoredProcedure) }));

app.MapAuthEndpoints();

app.Run();