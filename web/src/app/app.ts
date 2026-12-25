import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MsalBroadcastService, MsalService } from '@azure/msal-angular';
import { AccountInfo, InteractionStatus } from '@azure/msal-browser';
import { filter } from 'rxjs';
import { entraConfig } from './auth.config';

interface WeatherForecast {
  date: string;
  temperatureC: number;
  summary: string;
}

@Component({
  selector: 'app-root',
  imports: [],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit {
  private readonly authService = inject(MsalService);
  private readonly broadcastService = inject(MsalBroadcastService);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly accountName = signal<string | null>(null);
  protected readonly forecasts = signal<WeatherForecast[] | null>(null);
  protected readonly apiMessage = signal<string | null>(null);
  protected readonly authError = signal<string | null>(null);
  protected readonly isLoading = signal(false);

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
    this.authService.loginRedirect({
      scopes: [entraConfig.workspaceApiScope],
    }).subscribe({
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

    this.http.get<WeatherForecast[]>(`${entraConfig.workspaceApiUrl}/WeatherForecast`)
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

  private refreshAccount(): void {
    const activeAccount = this.authService.instance.getActiveAccount();
    const account = activeAccount ?? this.authService.instance.getAllAccounts()[0] ?? null;

    if (account && !activeAccount) {
      this.authService.instance.setActiveAccount(account);
    }

    this.accountName.set(this.getAccountName(account));
  }

  private getAccountName(account: AccountInfo | null): string | null {
    return account?.name ?? account?.username ?? null;
  }
}
