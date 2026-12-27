import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { BlockBlobClient } from '@azure/storage-blob';
import { Observable } from 'rxjs';
import { entraConfig } from './auth.config';

export interface Workspace {
  id: string;
  name: string;
  createdAtUtc: string;
}

export interface WorkspaceDocument {
  id: string;
  workspaceId: string;
  fileName: string;
  sizeBytes: number;
  createdAtUtc: string;
  status: string;
}

export interface UploadSession {
  documentId: string;
  uploadUrl: string;
  expiresAt: string;
  status: string;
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

  listDocuments(workspaceId: string): Observable<WorkspaceDocument[]> {
    return this.http.get<WorkspaceDocument[]>(
      `${this.apiUrl}/${encodeURIComponent(workspaceId)}/documents`,
    );
  }

  createUploadSession(
    workspaceId: string,
    fileName: string,
    sizeBytes: number,
  ): Observable<UploadSession> {
    return this.http.post<UploadSession>(
      `${this.apiUrl}/${encodeURIComponent(workspaceId)}/documents/upload-session`,
      { fileName, sizeBytes },
    );
  }

  async uploadPdf(
    uploadUrl: string,
    file: File,
    onProgress: (loadedBytes: number) => void,
  ): Promise<void> {
    const blobClient = new BlockBlobClient(uploadUrl);
    await blobClient.uploadData(file, {
      blobHTTPHeaders: { blobContentType: 'application/pdf' },
      conditions: { ifNoneMatch: '*' },
      onProgress: ({ loadedBytes }) => onProgress(loadedBytes),
    });
  }
}
