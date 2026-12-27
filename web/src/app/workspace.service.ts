import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { entraConfig } from './auth.config';

export interface Workspace {
  id: string;
  name: string;
  createdAtUtc: string;
}

@Injectable({ providedIn: 'root' })
export class WorkspaceService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${entraConfig.workspaceApiUrl}/api/workspaces`;

  list(): Observable<Workspace[]> {
    return this.http.get<Workspace[]>(this.apiUrl);
  }

  create(name: string): Observable<Workspace> {
    return this.http.post<Workspace>(this.apiUrl, { name });
  }
}
