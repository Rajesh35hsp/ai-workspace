using Microsoft.EntityFrameworkCore;
using WorkspaceApi.Data.Entities;

namespace WorkspaceApi.Data;

public sealed class WorkspaceDbContext(DbContextOptions<WorkspaceDbContext> options) : DbContext(options)
{
    public DbSet<Workspace> Workspaces => Set<Workspace>();

    public DbSet<Document> Documents => Set<Document>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Workspace>(entity =>
        {
            entity.ToTable("Workspaces");
            entity.HasKey(workspace => workspace.Id);
            entity.Property(workspace => workspace.Name)
                .HasMaxLength(200)
                .IsRequired();
            entity.Property(workspace => workspace.CreatedAtUtc)
                .HasDefaultValueSql("SYSUTCDATETIME()");
        });

        modelBuilder.Entity<Document>(entity =>
        {
            entity.ToTable("Documents");
            entity.HasKey(document => document.Id);
            entity.Property(document => document.FileName)
                .HasMaxLength(255)
                .IsRequired();
            entity.Property(document => document.BlobName)
                .HasMaxLength(1024)
                .IsRequired();
            entity.Property(document => document.ContentType)
                .HasMaxLength(255)
                .IsRequired();
            entity.Property(document => document.CreatedAtUtc)
                .HasDefaultValueSql("SYSUTCDATETIME()");
            entity.Property(document => document.Status)
                .HasConversion<string>()
                .HasMaxLength(32)
                .HasDefaultValue(DocumentProcessingStatus.PendingUpload);
            entity.HasIndex(document => document.BlobName)
                .IsUnique();
            entity.HasIndex(document => new { document.WorkspaceId, document.CreatedAtUtc });
            entity.HasOne(document => document.Workspace)
                .WithMany(workspace => workspace.Documents)
                .HasForeignKey(document => document.WorkspaceId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }
}
