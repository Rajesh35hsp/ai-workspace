import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MsalBroadcastService, MsalService } from '@azure/msal-angular';
import { AccountInfo, InteractionStatus } from '@azure/msal-browser';
import { filter, firstValueFrom } from 'rxjs';
import { entraConfig } from './auth.config';
import { Workspace, WorkspaceDocument, WorkspaceService } from './workspace.service';

interface WeatherForecast {
  date: string;
  temperatureC: number;
  summary: string;
}

@Component({
  selector: 'app-root',
  imports: [],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private static readonly MaxUploadBytes = 25 * 1024 * 1024;

  private readonly authService = inject(MsalService);
  private readonly broadcastService = inject(MsalBroadcastService);
  private readonly http = inject(HttpClient);
  private readonly workspaceService = inject(WorkspaceService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly accountName = signal<string | null>(null);
  protected readonly workspaces = signal<Workspace[]>([]);
  protected readonly selectedWorkspaceId = signal<string | null>(null);
  protected readonly documents = signal<WorkspaceDocument[]>([]);
  protected readonly forecasts = signal<WeatherForecast[] | null>(null);
  protected readonly apiMessage = signal<string | null>(null);
  protected readonly authError = signal<string | null>(null);
  protected readonly workspaceError = signal<string | null>(null);
  protected readonly workspaceMessage = signal<string | null>(null);
  protected readonly documentError = signal<string | null>(null);
  protected readonly documentMessage = signal<string | null>(null);
  protected readonly isLoadingDocuments = signal(false);
  protected readonly isUploading = signal(false);
  protected readonly uploadingFileName = signal<string | null>(null);
  protected readonly uploadProgressBytes = signal(0);
  protected readonly uploadTotalBytes = signal(0);
  protected readonly isLoading = signal(false);
  protected readonly isLoadingWorkspaces = signal(false);
  protected readonly isCreatingWorkspace = signal(false);
  protected workspaceName = '';

  private loadedWorkspaceAccountId: string | null = null;

  ngOnInit(): void {
    this.authService.handleRedirectObservable().subscribe({
      next: (result) => {
        if (result?.account) {
          this.authService.instance.setActiveAccount(result.account);
        }
        this.refreshAccount();
      },
      error: () => this.authError.set('Microsoft sign-in could not be completed.'),
    });

    this.broadcastService.inProgress$
      .pipe(
        filter((status) => status === InteractionStatus.None),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.refreshAccount());
  }

  protected signIn(): void {
    this.authError.set(null);
    this.authService
      .loginRedirect({
        scopes: [entraConfig.workspaceApiScope],
      })
      .subscribe({
        error: () => this.authError.set('Microsoft sign-in could not be started.'),
      });
  }

  protected signOut(): void {
    const account = this.authService.instance.getActiveAccount();
    this.authService.logoutRedirect({ account });
  }

  protected callWeatherApi(): void {
    this.apiMessage.set(null);
    this.authError.set(null);
    this.forecasts.set(null);
    this.isLoading.set(true);

    this.http
      .get<WeatherForecast[]>(`${entraConfig.workspaceApiUrl}/WeatherForecast`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (results) => {
          this.forecasts.set(results);
          this.apiMessage.set('The API accepted the Entra access token.');
          this.isLoading.set(false);
        },
        error: (error: unknown) => {
          this.isLoading.set(false);
          if (error instanceof HttpErrorResponse) {
            this.apiMessage.set(`The API request failed with HTTP ${error.status}.`);
            return;
          }
          this.apiMessage.set('The API request failed unexpectedly.');
        },
      });
  }

  protected onWorkspaceNameInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.workspaceName = event.target.value;
    }
  }

  protected createWorkspace(): void {
    const name = this.workspaceName.trim();
    if (!name || this.isCreatingWorkspace()) {
      return;
    }

    this.workspaceError.set(null);
    this.workspaceMessage.set(null);
    this.isCreatingWorkspace.set(true);

    this.workspaceService
      .create(name)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (workspace) => {
          this.workspaces.update((workspaces) =>
            [...workspaces, workspace].sort((left, right) => left.name.localeCompare(right.name)),
          );
          this.workspaceName = '';
          this.workspaceMessage.set(`Workspace "${workspace.name}" created.`);
          this.selectWorkspace(workspace.id);
          this.isCreatingWorkspace.set(false);
        },
        error: (error: unknown) => {
          this.workspaceError.set(this.getWorkspaceErrorMessage(error, 'create'));
          this.isCreatingWorkspace.set(false);
        },
      });
  }

  protected reloadWorkspaces(): void {
    this.loadWorkspaces();
  }

  private refreshAccount(): void {
    const activeAccount = this.authService.instance.getActiveAccount();
    const account = activeAccount ?? this.authService.instance.getAllAccounts()[0] ?? null;

    if (account && !activeAccount) {
      this.authService.instance.setActiveAccount(account);
    }

    this.accountName.set(this.getAccountName(account));

    if (account && account.homeAccountId !== this.loadedWorkspaceAccountId) {
      this.loadedWorkspaceAccountId = account.homeAccountId;
      this.loadWorkspaces();
    } else if (!account) {
      this.loadedWorkspaceAccountId = null;
      this.workspaces.set([]);
      this.selectedWorkspaceId.set(null);
      this.documents.set([]);
    }
  }

  private loadWorkspaces(): void {
    this.workspaceError.set(null);
    this.workspaceMessage.set(null);
    this.isLoadingWorkspaces.set(true);

    this.workspaceService
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (workspaces) => {
          this.workspaces.set(workspaces);
          const selectedWorkspaceId = this.selectedWorkspaceId();
          const selectedWorkspace = workspaces.find(
            (workspace) => workspace.id === selectedWorkspaceId,
          );
          if (selectedWorkspace) {
            this.loadDocuments(selectedWorkspace.id);
          } else if (workspaces.length > 0) {
            this.selectWorkspace(workspaces[0].id);
          } else {
            this.selectedWorkspaceId.set(null);
            this.documents.set([]);
          }
          this.isLoadingWorkspaces.set(false);
        },
        error: (error: unknown) => {
          this.workspaceError.set(this.getWorkspaceErrorMessage(error, 'load'));
          this.isLoadingWorkspaces.set(false);
        },
      });
  }

  private getWorkspaceErrorMessage(error: unknown, operation: 'load' | 'create'): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return 'Could not reach the Workspace API. Check that it is running and that CORS allows this app.';
      }
      if (error.status === 401) {
        return 'Your sign-in has expired. Sign in again to access workspaces.';
      }
      if (error.status === 403) {
        return 'Your account is signed in but does not have the Workspace.Access permission.';
      }
      return `Could not ${operation} workspaces (HTTP ${error.status}).`;
    }

    return `An unexpected error occurred while trying to ${operation} workspaces.`;
  }

  protected formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  }

  protected selectWorkspace(workspaceId: string): void {
    this.selectedWorkspaceId.set(workspaceId);
    this.documents.set([]);
    this.documentError.set(null);
    this.documentMessage.set(null);
    this.loadDocuments(workspaceId);
  }

  protected selectedWorkspace(): Workspace | undefined {
    return this.workspaces().find((workspace) => workspace.id === this.selectedWorkspaceId());
  }

  protected async uploadSelectedFile(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }

    const file = input.files?.[0];
    input.value = '';
    const workspaceId = this.selectedWorkspaceId();
    if (!file || !workspaceId || this.isUploading()) {
      return;
    }

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      this.documentError.set('Select a PDF file.');
      return;
    }
    if (file.size === 0 || file.size > App.MaxUploadBytes) {
      this.documentError.set('The PDF must be larger than 0 bytes and no larger than 25 MiB.');
      return;
    }

    this.documentError.set(null);
    this.documentMessage.set(null);
    this.isUploading.set(true);
    this.uploadingFileName.set(file.name);
    this.uploadProgressBytes.set(0);
    this.uploadTotalBytes.set(file.size);

    let uploadSessionCreated = false;
    let blobUploaded = false;
    try {
      const session = await firstValueFrom(
        this.workspaceService.createUploadSession(workspaceId, file.name, file.size),
      );
      uploadSessionCreated = true;

      await this.workspaceService.uploadPdf(session.uploadUrl, file, (loadedBytes) =>
        this.uploadProgressBytes.set(loadedBytes),
      );
      blobUploaded = true;

      const documents = await firstValueFrom(this.workspaceService.listDocuments(workspaceId));
      this.documents.set(documents);
      this.documentMessage.set(
        `Uploaded "${file.name}". Processing will be added in a later stage.`,
      );
    } catch (error: unknown) {
      this.documentError.set(this.getUploadErrorMessage(error, uploadSessionCreated, blobUploaded));
    } finally {
      this.isUploading.set(false);
      this.uploadingFileName.set(null);
      this.uploadProgressBytes.set(0);
      this.uploadTotalBytes.set(0);
    }
  }

  protected uploadProgressPercent(): number {
    const totalBytes = this.uploadTotalBytes();
    return totalBytes > 0
      ? Math.min(100, Math.round((this.uploadProgressBytes() / totalBytes) * 100))
      : 0;
  }

  protected formatBytes(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  protected formatDocumentStatus(status: string): string {
    return status === 'PendingUpload' ? 'Pending upload' : status;
  }

  protected reloadDocuments(): void {
    const workspaceId = this.selectedWorkspaceId();
    if (workspaceId) {
      this.loadDocuments(workspaceId);
    }
  }

  private loadDocuments(workspaceId: string): void {
    this.documentError.set(null);
    this.isLoadingDocuments.set(true);

    this.workspaceService
      .listDocuments(workspaceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (documents) => {
          if (this.selectedWorkspaceId() === workspaceId) {
            this.documents.set(documents);
          }
          this.isLoadingDocuments.set(false);
        },
        error: (error: unknown) => {
          this.documentError.set(this.getUploadErrorMessage(error, false, false));
          this.isLoadingDocuments.set(false);
        },
      });
  }

  private getUploadErrorMessage(
    error: unknown,
    uploadSessionCreated: boolean,
    blobUploaded: boolean,
  ): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return 'Could not reach the Workspace API. Check that it is running and that CORS allows this app.';
      }
      if (error.status === 401) {
        return 'Your sign-in has expired. Sign in again to manage documents.';
      }
      if (error.status === 403) {
        return 'Your account does not have the Workspace.Access permission.';
      }
      if (error.status === 404) {
        return 'The selected workspace could not be found.';
      }
      if (uploadSessionCreated && blobUploaded) {
        return 'The PDF uploaded, but the document list could not be refreshed. Try refreshing the list.';
      }
      return `The document request failed with HTTP ${error.status}.`;
    }

    if (uploadSessionCreated) {
      return blobUploaded
        ? 'The PDF uploaded, but the document list could not be refreshed. Try refreshing the list.'
        : 'Blob upload failed. The reserved document remains PendingUpload; select the file again to create a new upload session.';
    }

    return 'Could not create an upload session. No file was uploaded.';
  }

  private getAccountName(account: AccountInfo | null): string | null {
    return account?.name ?? account?.username ?? null;
  }
}
