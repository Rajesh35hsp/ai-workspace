using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using WorkspaceApi.Data;
using WorkspaceApi.Data.Entities;

namespace WorkspaceApi.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces")]
public sealed class WorkspacesController(WorkspaceDbContext dbContext) : ControllerBase
{
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<WorkspaceResponse>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<WorkspaceResponse>>> GetWorkspaces(CancellationToken cancellationToken)
    {
        var workspaces = await dbContext.Workspaces
            .AsNoTracking()
            .OrderBy(workspace => workspace.Name)
            .ThenBy(workspace => workspace.Id)
            .Select(workspace => new WorkspaceResponse(
                workspace.Id,
                workspace.Name,
                workspace.CreatedAtUtc))
            .ToListAsync(cancellationToken);

        return Ok(workspaces);
    }

    [HttpPost]
    [ProducesResponseType<WorkspaceResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<WorkspaceResponse>> CreateWorkspace(
        CreateWorkspaceRequest request,
        CancellationToken cancellationToken)
    {
        var workspace = new Workspace
        {
            Name = request.Name.Trim()
        };

        dbContext.Workspaces.Add(workspace);
        await dbContext.SaveChangesAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, new WorkspaceResponse(
            workspace.Id,
            workspace.Name,
            workspace.CreatedAtUtc));
    }
}

public sealed record CreateWorkspaceRequest(
    [param: Required]
    [param: StringLength(200, MinimumLength = 1)]
    string Name);

public sealed record WorkspaceResponse(Guid Id, string Name, DateTime CreatedAtUtc);
