using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using WorkspaceApi.Data;
using WorkspaceApi.Data.Entities;
using WorkspaceApi.Storage;

namespace WorkspaceApi.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{workspaceId:guid}/documents")]
public sealed class DocumentsController(
    WorkspaceDbContext dbContext,
    BlobUploadSasService uploadSasService) : ControllerBase
{
    private const long MaxUploadBytes = 25 * 1024 * 1024;

    [HttpGet]
    [ProducesResponseType<IReadOnlyList<DocumentResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<IReadOnlyList<DocumentResponse>>> GetDocuments(
        Guid workspaceId,
        CancellationToken cancellationToken)
    {
        var workspaceExists = await dbContext.Workspaces
            .AnyAsync(workspace => workspace.Id == workspaceId, cancellationToken);
        if (!workspaceExists)
        {
            return NotFound();
        }

        var documents = await dbContext.Documents
            .AsNoTracking()
            .Where(document => document.WorkspaceId == workspaceId)
            .OrderByDescending(document => document.CreatedAtUtc)
            .ThenBy(document => document.Id)
            .Select(document => new DocumentResponse(
                document.Id,
                document.WorkspaceId,
                document.FileName,
                document.SizeBytes,
                document.CreatedAtUtc,
                document.Status.ToString()))
            .ToListAsync(cancellationToken);

        return Ok(documents);
    }

    [HttpPost("upload-session")]
    [ProducesResponseType<UploadSessionResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<UploadSessionResponse>> CreateUploadSession(
        Guid workspaceId,
        CreateUploadSessionRequest request,
        CancellationToken cancellationToken)
    {
        var workspaceExists = await dbContext.Workspaces
            .AnyAsync(workspace => workspace.Id == workspaceId, cancellationToken);
        if (!workspaceExists)
        {
            return NotFound();
        }

        var fileName = Path.GetFileName(request.FileName.Replace('\\', '/')).Trim();
        if (!fileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
        {
            ModelState.AddModelError(nameof(request.FileName), "Only PDF files are supported.");
            return ValidationProblem(ModelState);
        }

        if (request.SizeBytes > MaxUploadBytes)
        {
            ModelState.AddModelError(nameof(request.SizeBytes), "The file must not exceed 25 MiB.");
            return ValidationProblem(ModelState);
        }

        var documentId = Guid.NewGuid();
        var blobName = $"{workspaceId:D}/{documentId:D}.pdf";
        var (uploadUri, expiresAt) = await uploadSasService.CreateUploadUriAsync(blobName, cancellationToken);
        var document = new Document
        {
            Id = documentId,
            WorkspaceId = workspaceId,
            FileName = fileName,
            BlobName = blobName,
            ContentType = "application/pdf",
            SizeBytes = request.SizeBytes,
            Status = DocumentProcessingStatus.PendingUpload
        };

        dbContext.Documents.Add(document);
        await dbContext.SaveChangesAsync(cancellationToken);

        var response = new UploadSessionResponse(
            document.Id,
            uploadUri,
            expiresAt,
            document.Status.ToString());

        return CreatedAtAction(nameof(GetDocuments), new { workspaceId }, response);
    }
}

public sealed record CreateUploadSessionRequest(
    [param: Required]
    [param: StringLength(255, MinimumLength = 1)]
    string FileName,
    [param: Range(1, 26214400)]
    long SizeBytes);

public sealed record UploadSessionResponse(
    Guid DocumentId,
    Uri UploadUrl,
    DateTimeOffset ExpiresAt,
    string Status);

public sealed record DocumentResponse(
    Guid Id,
    Guid WorkspaceId,
    string FileName,
    long SizeBytes,
    DateTime CreatedAtUtc,
    string Status);
