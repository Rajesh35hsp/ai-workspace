namespace WorkspaceApi.Data.Entities;

public enum DocumentProcessingStatus
{
    PendingUpload,
    Queued,
    Processing,
    Indexed,
    Failed
}
