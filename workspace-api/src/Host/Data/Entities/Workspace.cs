namespace WorkspaceApi.Data.Entities;

public sealed class Workspace
{
    public Guid Id { get; set; }

    public required string Name { get; set; }

    public DateTime CreatedAtUtc { get; set; }

    public ICollection<Document> Documents { get; } = new List<Document>();
}
