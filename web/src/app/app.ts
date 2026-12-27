import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MsalBroadcastService, MsalService } from '@azure/msal-angular';
import { AccountInfo, InteractionStatus } from '@azure/msal-browser';
import { filter } from 'rxjs';
import { entraConfig } from './auth.config';
import { Workspace, WorkspaceService } from './workspace.service';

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
  private readonly authService = inject(MsalService);
  private readonly broadcastService = inject(MsalBroadcastService);
  private readonly http = inject(HttpClient);
  private readonly workspaceService = inject(WorkspaceService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly accountName = signal<string | null>(null);
  protected readonly workspaces = signal<Workspace[]>([]);
  protected readonly forecasts = signal<WeatherForecast[] | null>(null);
  protected readonly apiMessage = signal<string | null>(null);
  protected readonly authError = signal<string | null>(null);
  protected readonly workspaceError = signal<string | null>(null);
  protected readonly workspaceMessage = signal<string | null>(null);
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

  private getAccountName(account: AccountInfo | null): string | null {
    return account?.name ?? account?.username ?? null;
  }
}
