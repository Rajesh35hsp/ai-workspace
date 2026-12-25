export const entraConfig = {
  tenantId: 'a3d4cb22-df83-4cf9-a48f-c8bb30b8cf35',
  spaClientId: 'c4c560b4-6e6f-4019-ba90-a68836291b77',
  authority: 'https://login.microsoftonline.com/a3d4cb22-df83-4cf9-a48f-c8bb30b8cf35',
  redirectUri: 'http://localhost:4200/',
  postLogoutRedirectUri: 'http://localhost:4200/',
  workspaceApiUrl: 'http://localhost:5126',
  workspaceApiScope: 'api://ai-workspace-api-dev/Workspace.Access',
} as const;
