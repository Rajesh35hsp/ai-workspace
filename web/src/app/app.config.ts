import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import {
  InteractionType,
  IPublicClientApplication,
  PublicClientApplication,
} from '@azure/msal-browser';
import {
  MsalBroadcastService,
  MsalInterceptor,
  MsalInterceptorConfiguration,
  MsalService,
  MSAL_INSTANCE,
  MSAL_INTERCEPTOR_CONFIG,
} from '@azure/msal-angular';

import { routes } from './app.routes';
import { entraConfig } from './auth.config';

function createMsalInstance(): IPublicClientApplication {
  return new PublicClientApplication({
    auth: {
      clientId: entraConfig.spaClientId,
      authority: entraConfig.authority,
      redirectUri: entraConfig.redirectUri,
      postLogoutRedirectUri: entraConfig.postLogoutRedirectUri,
    },
  });
}

function createMsalInterceptorConfig(): MsalInterceptorConfiguration {
  return {
    interactionType: InteractionType.Redirect,
    protectedResourceMap: new Map([
      [`${entraConfig.workspaceApiUrl}/WeatherForecast`, [entraConfig.workspaceApiScope]],
      [`${entraConfig.workspaceApiUrl}/api/workspaces`, [entraConfig.workspaceApiScope]],
      [`${entraConfig.workspaceApiUrl}/api/workspaces/*`, [entraConfig.workspaceApiScope]],
    ]),
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withInterceptorsFromDi()),
    {
      provide: MSAL_INSTANCE,
      useFactory: createMsalInstance,
    },
    {
      provide: MSAL_INTERCEPTOR_CONFIG,
      useFactory: createMsalInterceptorConfig,
    },
    {
      provide: HTTP_INTERCEPTORS,
      useClass: MsalInterceptor,
      multi: true,
    },
    MsalService,
    MsalBroadcastService,
  ],
};
