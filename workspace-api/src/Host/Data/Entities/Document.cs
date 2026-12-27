namespace WorkspaceApi.Data.Entities;

public sealed class Document
{
    public Guid Id { get; set; }

    public Guid WorkspaceId { get; set; }

    public required string FileName { get; set; }

    public required string BlobName { get; set; }

    public required string ContentType { get; set; }

    public long SizeBytes { get; set; }

    public DateTime CreatedAtUtc { get; set; }

    public DocumentProcessingStatus Status { get; set; } = DocumentProcessingStatus.PendingUpload;

    public Workspace Workspace { get; set; } = null!;
}
