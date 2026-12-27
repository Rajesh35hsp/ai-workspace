using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Azure.Identity;
using Azure.Storage.Blobs;
using Microsoft.Identity.Web;
using Microsoft.OpenApi;
using WorkspaceApi.Data;
using WorkspaceApi.Storage;

var builder = WebApplication.CreateBuilder(args);

if (builder.Environment.IsDevelopment())
{
    builder.Configuration.AddJsonFile("appsettings.Local.json", optional: true, reloadOnChange: true);
}

builder.Services.AddControllers();
builder.Services.AddDbContext<WorkspaceDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("WorkspaceDb")));
builder.Services.AddSingleton(provider =>
{
    var configuration = provider.GetRequiredService<IConfiguration>();
    var serviceUri = configuration["Storage:BlobServiceUri"];
    if (!Uri.TryCreate(serviceUri, UriKind.Absolute, out var blobServiceUri) ||
        blobServiceUri.Scheme != Uri.UriSchemeHttps)
    {
        throw new InvalidOperationException("Storage:BlobServiceUri must be an absolute HTTPS URI.");
    }

    return new BlobServiceClient(blobServiceUri, new DefaultAzureCredential());
});
builder.Services.AddSingleton<BlobUploadSasService>();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo { Title = "Workspace API", Version = "v1" });
    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        Description = "Paste an access token containing the Workspace.Access scope. Do not include the 'Bearer ' prefix."
    });
    options.AddSecurityRequirement(document => new OpenApiSecurityRequirement
    {
        [new OpenApiSecuritySchemeReference("Bearer", document)] = []
    });
});
builder.Services.AddCors(options =>
{
    options.AddPolicy("AngularDevelopment", policy =>
        policy.WithOrigins("http://localhost:4200")
            .AllowAnyHeader()
            .AllowAnyMethod());
});

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddMicrosoftIdentityWebApi(builder.Configuration.GetSection("AzureAd"));

var workspaceAccessPolicy = new AuthorizationPolicyBuilder()
    .RequireAuthenticatedUser()
    .RequireScope("Workspace.Access")
    .Build();

builder.Services.AddAuthorization(options =>
{
    options.DefaultPolicy = workspaceAccessPolicy;
    options.FallbackPolicy = workspaceAccessPolicy;
});

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseHttpsRedirection();
app.UseCors("AngularDevelopment");
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapGet("/health/live", () => Results.Ok(new { status = "live" })).AllowAnonymous();
app.MapGet("/health/ready", () => Results.Ok(new { status = "ready" })).AllowAnonymous();

app.Run();
