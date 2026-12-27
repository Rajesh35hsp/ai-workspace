using Azure.Storage.Blobs;
using Azure.Storage.Sas;

namespace WorkspaceApi.Storage;

public sealed class BlobUploadSasService(
    BlobServiceClient blobServiceClient,
    IConfiguration configuration)
{
    private readonly string _containerName = configuration["Storage:DocumentsContainerName"]
        ?? throw new InvalidOperationException("Storage:DocumentsContainerName is required.");
    private readonly int _sasLifetimeMinutes = configuration.GetValue<int?>("Storage:UploadSasLifetimeMinutes")
        ?? throw new InvalidOperationException("Storage:UploadSasLifetimeMinutes is required.");

    public async Task<(Uri UploadUri, DateTimeOffset ExpiresAt)> CreateUploadUriAsync(
        string blobName,
        CancellationToken cancellationToken)
    {
        if (_sasLifetimeMinutes is < 1 or > 60)
        {
            throw new InvalidOperationException("Storage:UploadSasLifetimeMinutes must be between 1 and 60.");
        }

        var now = DateTimeOffset.UtcNow;
        var expiresAt = now.AddMinutes(_sasLifetimeMinutes);
        var delegationKey = await blobServiceClient.GetUserDelegationKeyAsync(
            now.AddMinutes(-5),
            expiresAt,
            cancellationToken);
        var blobClient = blobServiceClient
            .GetBlobContainerClient(_containerName)
            .GetBlobClient(blobName);
        var sasBuilder = new BlobSasBuilder
        {
            BlobContainerName = _containerName,
            BlobName = blobName,
            Resource = "b",
            StartsOn = now.AddMinutes(-5),
            ExpiresOn = expiresAt,
            Protocol = SasProtocol.Https
        };
        sasBuilder.SetPermissions(BlobSasPermissions.Create | BlobSasPermissions.Write);

        return (blobClient.GenerateUserDelegationSasUri(sasBuilder, delegationKey.Value), expiresAt);
    }
}
