# Document Workspace Prototype: implementation guide

Build an Angular **Workspaces** tab where users can create or select a named workspace, upload one or more PDFs directly to Azure Blob Storage, and ask questions with page-level citations once indexing finishes. A workspace is a group of related documents, such as an operations handbook and its checklists.

The sample reuses the repository's .NET 10 isolated Functions ingestion pipeline, Azure AI Search retrieval, and Copilot Studio assistant adapter. **New sample wiring** is called out explicitly: the Angular tab, the upload-to-queue handoff, document-level indexing and status, and access checks. The current React client and its separate GPT metadata extraction endpoint are not part of this RAG path.

### Naming and compatibility

Use **workspace**, `workspaceId`, and `/api/workspaces` in the prototype UI and public API. At repository integration boundaries, map `workspaceId` to the existing `ContractId`/`contractId` fields and map workspace scope to `Contract` (assistant domain) or `contract` (Search HTTP request). Expose the citation's grouping ID as `workspaceId` in public responses; keep the document ID separate. Keep existing queue names, internal Search routes, index field names, and configuration keys where the reused code depends on them.

## Architecture and data flow

```text
Angular Workspaces tab
  |  create/select workspace, reserve document, request upload URL (Entra JWT)
  v
Workspace API --------------------------> Azure SQL (workspaces, documents, outbox)
  |  returns a short-lived SAS for one blob
  v
Browser ----------------- PDF bytes --> Private Blob Storage (documents)
  |  POST upload-complete                        ^
  v                                              | PDF read by managed identity
Workspace API / outbox publisher --> Service Bus q.ingest
  --> q.extract --> q.chunk --> q.enrich --> q.embed --> q.index
       |                                         |          |
       v                                         v          v
  Document Intelligence                  Azure OpenAI   Azure AI Search
  prebuilt-layout                        embeddings     chunk index

Angular --> assistant-svc --> Copilot Studio --> search-svc --> Azure AI Search
                                  ^                  |
                                  |                  +--> Azure OpenAI query embedding
                                  +----- snippets and citation metadata
Angular <-- assistant-svc <------- grounded answer and citations
```

Ingestion is asynchronous. A successful Blob upload does **not** mean the PDF is searchable. The sample exposes document status and enables Q&A only when at least one authorized document in the selected workspace is indexed. The browser never accesses Service Bus, Search, OpenAI, or Copilot Studio directly.

The repository starts ingestion at [`q.ingest`](./ContractsIngestion/src/Functions/ContractIngestion/IngestFn.cs); it does not supply the publisher. This guide adds an authenticated **upload-complete** endpoint and an outbox publisher before that queue. It does not replace the pipeline with a Blob trigger or add Event Grid as a second producer.

## Implementation stages

| Stage | Build | Ready when |
|---|---|---|
| 1 | [Scaffold and provision the foundation](#stage-1-scaffold-and-provision-the-foundation) | Dev identities can access the services they need, and the SQL and search schemas exist. |
| 2 | [Workspace UI and direct PDF upload](#stage-2-build-workspace-management-and-direct-pdf-upload) | A signed-in user can create a workspace and upload a PDF to its private blob. |
| 3 | [Upload completion and ingestion](#stage-3-complete-uploads-and-run-ingestion) | One completed upload produces searchable chunks and reaches `Indexed`. |
| 4 | [Workspace-scoped retrieval](#stage-4-add-workspace-scoped-retrieval) | Search returns evidence and page metadata only from the selected workspace. |
| 5 | [Grounded Q&A and citations](#stage-5-connect-the-assistant-and-show-citations) | Angular shows an answer with a citation that opens the correct PDF page. |
| 6 | [End-to-end verification and deployment](#stage-6-verify-end-to-end-and-deploy) | The deployed prototype passes the upload-to-answer smoke test as a signed-in user. |

### Stage 1: Scaffold and provision the foundation

Install the .NET 10 SDK, Azure Functions Core Tools v4 with .NET 10 isolated support, Azure CLI, and Node.js compatible with your Angular CLI version. Run `az login` in the dev tenant for local Azure SDK authentication. Use Azurite for local Functions host storage if desired; the full flow uses real dev Service Bus, Document Intelligence, Azure OpenAI, Azure AI Search, and Copilot Studio resources. Use synthetic PDFs for development.

#### Azure services and SDKs

| Service | Purpose and repository choice | Identity/configuration |
|---|---|---|
| Microsoft Entra ID | Angular MSAL sign-in, ASP.NET JWT validation, and delegated On-Behalf-Of (OBO) from the assistant to Copilot Studio | Register the SPA, Workspace API, and Assistant API; expose delegated scopes for both APIs. Grant the assistant delegated `CopilotStudio.Copilots.Invoke` and the required consent. |
| Azure Blob Storage | Private `documents` and `processed` containers. Browser uses `@azure/storage-blob` and `BlockBlobClient.uploadData`; .NET ingestion uses `Azure.Storage.Blobs` **12.30.1** | Issue short-lived, single-blob user delegation SAS URLs from the Workspace API. Use managed identity for server reads/writes. Configure Blob CORS for the Angular origin. |
| Azure SQL | Workspace/document records and extracted OCR text via EF Core SQL Server **10.0.12** in ingestion; add status and outbox to the sample | The Functions identity needs only the SQL grants its repository requires. The Workspace API owns document creation and outbox writes. Prefer Entra authentication. |
| Azure Service Bus + Functions | .NET 10 isolated worker **2.52.0**, Service Bus extension **5.24.0**. Provision `q.ingest`, `q.extract`, `q.chunk`, `q.enrich`, `q.embed`, `q.index`, `q.delete`, and `q.quarantine` | Publisher: Data Sender. Pipeline: Data Receiver and Data Sender for downstream and dead-letter handling. Use `SB_CONN__fullyQualifiedNamespace`. |
| Azure Table Storage | Ingestion replay state and assistant conversation context (separate tables); `Azure.Data.Tables` **12.13.0** | Grant Storage Table Data Contributor to each service identity on its table or account scope. |
| Azure AI Document Intelligence | `Azure.AI.DocumentIntelligence` **1.0.0**, model ID `prebuilt-layout` | Managed identity and Cognitive Services User on the resource. |
| Azure OpenAI | `Azure.AI.OpenAI` **2.1.0**, `text-embedding-3-small`, **1,536 dimensions**, for both chunks and queries | Deploy the same model for both paths; grant Cognitive Services OpenAI User. No Azure OpenAI chat deployment is required for this path. |
| Azure AI Search | `Azure.Search.Documents` **12.0.0**. One shared index per environment; full-text plus vector retrieval, optional semantic ranker | Provision the schema independently. Ingestion uses Search Index Data Contributor; retrieval uses Search Index Data Reader. Use a separate provisioning identity for schema changes. |
| Copilot Studio | Published custom agent; `Microsoft.Agents.CopilotStudio.Client` **1.9.205**, Direct-to-Engine | Assistant exchanges the incoming user token for a delegated token. The repository's agent HTTP action pattern uses a server-side `X-Api-Key` for Search, with Entra JWT as a separate server-to-server option. |
| Hosting and monitoring | Static hosting for Angular, App Service or equivalent for ASP.NET APIs, Functions v4 hosting for ingestion, Application Insights and Azure Monitor | Use `Azure.Identity` **1.21.0** / `DefaultAzureCredential` for Azure data-plane clients. Use a supported .NET 10 isolated Functions plan and configure runtime host storage separately. |

For user delegation SAS, grant the API identity `Storage Blob Delegator` at account scope (or another role that grants delegation key generation) plus appropriate blob data access. Scope the Functions blob grants to source reads and processed writes. Store server secrets in Key Vault or equivalent; no secrets belong in Angular environment files.

#### Project layout

```text
document-workspace-prototype/
  web/                         Angular app, Workspaces tab and Assistant panel
  workspace-api/src/           ASP.NET Core: workspaces, upload sessions, status, outbox
  ingestion/src/               Functions, Application, Domain, Repository
  search-svc/src/              Host, Api, Application, Domain
  assistant-svc/src/           Host, Api, Application, Domain
  infra/                       Resource definitions, SQL migrations, index schema
```

Keep the source separation: functions/controllers own transport; application services use domain interfaces; host startup wires SDK clients. Use [ingestion startup](./ContractsIngestion/src/Functions/StartUpAddOn.cs), [search startup](./search-svc/src/Host/StartUpAddOn.cs), and [assistant startup](./assistant-svc/src/Host/StartUpAddOn.cs) as composition roots. Model workspaces with a stable ID and display name, and documents with a workspace ID, integer key, display name, blob name, and processing state. Keep [`contract_document`](./ContractsIngestion/src/Repository/EntityFramework/Entity/ContractDocument.cs) as the SQL mapping for the reused extraction repository; use the [database scripts](./ContractMgmt_DB/contract_management/) as a reference. You do not need to deploy the older OCR function app for this sample.

Provision the containers, queues, tables, database and search index using the [configuration reference](#configuration-reference) and [index schema](#provision-the-search-index-before-deploying-the-writer). Set local redirects and API/Blob CORS for `http://localhost:4200`.

### Stage 2: Build workspace management and direct PDF upload

| Sample endpoint | Purpose |
|---|---|
| `GET /api/workspaces`, `POST /api/workspaces` | List workspaces visible to the caller; create a named workspace. |
| `POST /api/workspaces/{id}/documents/upload-session` | Reserve a SQL document row and blob name. Return `documentKey`, `uploadUrl`, and `expiresAt`. |
| `GET /api/workspaces/{id}/documents` | List documents and their status. Start with `PendingUpload`; Stage 3 adds `Queued`, `Processing`, `Indexed`, and `Failed`. |

1. **Angular tab:** Use `ng new web --routing --style=scss` in the prototype folder. Add `@azure/msal-angular`, `@azure/msal-browser`, and `@azure/storage-blob`. Build a workspace list, create form, document list, file picker, and upload/status indicators. Configure MSAL to attach tokens only to the API URLs, not the SAS URL.
2. **Reserve a document:** Authenticate and authorize against the selected workspace. Allocate an active row with the SQL integer `contract_document_key` before minting the SAS; `DocumentExtractionService` parses `DocumentKey` as an integer and uses it to find the row. Generate the blob name on the server (for example `{workspaceId}/{documentKey}/{randomId}.pdf` in the `documents` container). Do not use the original filename as the storage key.
3. **Issue the URL:** Use `BlobServiceClient.GetUserDelegationKeyAsync` with managed identity and `BlobSasBuilder` with `Resource = "b"`, HTTPS-only, a short expiry, and only create/write permissions required by the upload mode. Use a unique blob per upload and never reuse it for replacement. The repo's [browser upload helper](./ContractMgmt/Client/src/components/shared/providers/azureService.jsx) demonstrates `uploadData`; its container-level SAS is broader than this sample requires.
4. **Upload:** Configure Blob Storage CORS for browser `PUT` from the exact frontend origin, including SDK request headers. Check that the network request carrying the file goes to Blob Storage and that an upload without a SAS is rejected.

Angular upload example (inside an injected service with `http` and `workspaceApi` configured):

```ts
import { BlockBlobClient } from '@azure/storage-blob';
import { firstValueFrom } from 'rxjs';

type UploadSession = { documentKey: number; uploadUrl: string; expiresAt: string };

async function uploadPdf(workspaceId: string, file: File, progress: (bytes: number) => void) {
  const documents = `${workspaceApi}/api/workspaces/${encodeURIComponent(workspaceId)}/documents`;
  const session = await firstValueFrom(http.post<UploadSession>(
    `${documents}/upload-session`, { fileName: file.name, size: file.size }));

  await new BlockBlobClient(session.uploadUrl).uploadData(file, {
    blobHTTPHeaders: { blobContentType: 'application/pdf' },
    conditions: { ifNoneMatch: '*' },
    onProgress: ({ loadedBytes }) => progress(loadedBytes),
  });

  return session.documentKey; // Stage 3 uses this key to complete the upload.
}
```

### Stage 3: Complete uploads and run ingestion

1. **Complete:** Add `POST /api/workspaces/{id}/documents/{key}/complete`. Authorize the workspace and resolve the blob from the stored document row, not a URL supplied by the caller. Read blob properties with the service identity; capture its ETag and check its size and expected path. Treat the browser's declared MIME type as advisory. Validate PDF content (and malware-scan where required) before sending it for analysis. Return `202 Accepted` with a status URL. Angular calls this endpoint after `uploadPdf` returns and polls the document list until `Indexed` or `Failed`. Let the user retry completion without re-uploading.
2. **Publish:** Save the `Queued` state and an outbox row in one SQL transaction keyed by the document and ETag. The publisher sends an [`IngestMessage`](./ContractsIngestion/src/Domain/Models/IngestMessage.cs) to `q.ingest`, then marks the outbox row sent. Use a stable queue `MessageId` per document version and enable Service Bus duplicate detection where supported; consumers still need replay handling. Never include a SAS in a queue message.
3. **Run the worker:** Reuse the queue stages below. Record `Processing` once ingestion starts and persist the final status after indexing or terminal failure. Verify that repeating completion does not create a second ingestion run for the same blob version.

Example queue payload for workspace `W-1042`. Map `workspaceId` to `ContractId` here; leave the unused domain-specific metadata empty. Serialize with default `System.Text.Json` property names to match the Functions consumer.

```json
{
  "ContractId": "W-1042",
  "DocumentKey": "42",
  "BlobUrl": "https://<storage-account>.blob.core.windows.net/documents/W-1042/42/<unique-id>.pdf",
  "Etag": "\"<value-returned-by-blob-storage>\"",
  "ContractType": "",
  "Client": "",
  "Vendor": "",
  "ParentContractId": ""
}
```

#### Repository ingestion stages

| Stage | Implementation |
|---|---|
| `q.ingest` | [`IngestFn`](./ContractsIngestion/src/Functions/ContractIngestion/IngestFn.cs) checks the workspace ID in `ContractId` and verifies blob existence, then emits an `IngestionEnvelope` to `q.extract`. |
| `q.extract` | [`DocumentExtractionService`](./ContractsIngestion/src/Application/DocumentExtractionService.cs) reads the PDF with `DocumentIntelligenceClient.AnalyzeDocumentAsync(WaitUntil.Completed, "prebuilt-layout", ...)`. Preserve pages, heading roles and Markdown tables; fall back to OCR lines. Save `{ contractBody: ... }` and the OCR flag to SQL. |
| `q.chunk` | [`ChunkingService`](./ContractsIngestion/src/Application/ChunkingService.cs) implements paragraph-aware slicing with a 1,500-character target and a 200-character overlap target. These are character settings, not token counts or a hard bound for every chunk. Carry heading path, ordinal and page range. |
| `q.enrich` | [`EnrichmentService`](./ContractsIngestion/src/Application/EnrichmentService.cs) adds grouping metadata, deterministic IDs, and a source URL. The current `ClauseType` is `"general"`; no classifier or LLM is used here. |
| `q.embed` | [`EmbeddingService`](./ContractsIngestion/src/Application/EmbeddingService.cs) uses Azure OpenAI `EmbeddingClient.GenerateEmbeddingsAsync` on text batches of 16. Preserve metadata when mapping returned vectors to chunks. |
| `q.index` | [`ChunkIndexService`](./ContractsIngestion/src/Application/ChunkIndexService.cs) uses `MergeOrUploadDocumentsAsync` in groups of up to 1,000. Keep `q.delete` for workspace-wide removal using the mapped `ContractId`; implement a document-specific delete for the sample's per-document UI. |

Between stages, store intermediate JSON in the private `processed` container; the queue envelope carries the Blob reference, not the full document or vectors. Preserve the correlation ID across stages. Reuse the extraction state pattern keyed by Blob URL and ETag and the [dead-letter reprocessor](./ContractsIngestion/src/Functions/ContractIngestion/DlqProcessorFn.cs), which caps reprocessing and quarantines unhandled work. Set deliberate lifetimes for intermediate artifacts.

**Required adaptations for multiple documents and completion:**

- **Stable document identity.** The repo's chunk ID inputs are `ContractId`, page range, heading and ordinal, so two documents in one workspace can collide. Carry the stable document key and display name through `SourceInfo`/enrichment/embedding/index mapping; include the document key in deterministic chunk IDs. Add `DocumentId` and `DocumentName` to the index and populate them: the retrieval projection already expects them but the repo's writer does not set them. Use the same ID in citations and the authorized download endpoint. On replacement, remove old chunks that are not in the new version, or isolate versions and only query the active one.
- **Index completion.** The repo sets the extraction marker before the rest of the pipeline has finished, and the index writer logs per-item failures. Do not equate either with success. Mark `Indexed` only after all expected index writes succeed; retry failed items or surface a terminal failure. Tie each completion to its document version, and make extraction replay resume from saved output or use durable stage transitions rather than treating an extraction marker as end-to-end completion. Use per-document status in the UI and allow for a short index visibility delay.

#### Provision the search index before deploying the writer

Use the same endpoint and index name on both sides. Match field names and types:

- `Id`: string key. `ContractId` (workspace ID), `ContractType`, `ClauseType`: filterable strings.
- `Client`, `Vendor`: searchable and filterable. `HeadingPath`, `Text`: searchable with `en.microsoft`.
- `PageStart`, `PageEnd`: filterable and sortable integers. `SourceUrl`: private canonical Blob URL, never a SAS.
- `Embedding`: searchable `Collection(Edm.Single)`, 1,536 dimensions, assigned to `default-vector-profile`. Define that profile with an HNSW algorithm using cosine similarity for the sample. Both services generate vectors themselves; no Search indexer/vectorizer is required.
- `DocumentId`: retrievable/filterable string, `DocumentName`: retrievable string (sample additions). If enabling semantic ranking, configure `HeadingPath` and `Text` in the semantic configuration and use its exact name in Search settings.

### Stage 4: Add workspace-scoped retrieval

1. **Search API:** Reuse [`QueryEmbeddingService`](./search-svc/src/Application/QueryEmbeddingService.cs), [`AzureSearchContractRetriever`](./search-svc/src/Application/Retrieval/AzureSearchContractRetriever.cs), and the [SearchController](./search-svc/src/Api/Controllers/SearchController.cs). One Azure AI Search request combines full-text query and weighted k-NN vector query on `Embedding`. Defaults are `Size=10`, `KNearestNeighbors=10`, `VectorWeight=1.0`. Optional semantic reranking uses the semantic score when available; `MinimumEvidenceScore=0` disables evidence filtering. Tune thresholds using representative questions about your PDFs rather than treating the score as a probability.
2. **Filtering and citations:** Use workspace scope in the prototype. Internally, `POST /api/search/contracts` validates `scope: "contract"` with the workspace ID in `contractId`. The repo also supports `global` without an ID; do not expose it in the prototype. Compose filters server-side and never accept raw OData from the caller. Return text, score and citations with the grouping ID, document ID/name, page range, heading and snippet. Example internal request:

   ```json
   {
     "query": "How often should the equipment be inspected?",
     "scope": "contract",
     "contractId": "W-1042",
     "correlationId": "example-request-1"
   }
   ```

3. **Verify retrieval before wiring the agent:** Use a configured server credential and query two workspaces with similar source text. Confirm each result carries the expected document and page from the requested workspace. Distinguish no evidence (empty results) from dependency failure (`503`).

**Authorization boundary:** The repo's search authorization filter is a no-op; workspace scoping and a shared agent key are not workspace-level authorization. For a minimal prototype using the static-key action, restrict it to a single access domain where every admitted user may read the entire corpus. For different entitlements, authorize the requested workspace at conversation creation and on message use, and implement an authorization filter in `search-svc` based on a validated principal or verifiable server-issued retrieval context carried through the agent. Do not deploy a shared index across access domains until that filter is enforced. Never use a prompt, an unverified caller identity, or a workspace ID alone to grant access.

### Stage 5: Connect the assistant and show citations

| Sample endpoint | Purpose |
|---|---|
| `POST /api/assistant/conversations` | Accept `{ workspaceId }`. Authorize the workspace and map the request to `{ scope: "Contract", contractId }` in the reused assistant service. |
| `POST /api/assistant/conversations/{id}/messages` | Accept `{ message }`. Return the answer and citations using `workspaceId` in the public response. Do not accept scope overrides here. |
| `GET /api/workspaces/{id}/documents/{key}/content` | Authorize source access and stream the PDF or issue a separate short-lived read SAS. |

1. **Assistant API:** Adapt the public DTOs in the [AssistantController](./assistant-svc/src/Api/Controllers/AssistantController.cs) and reuse [`AssistantService`](./assistant-svc/src/Application/AssistantService.cs) and [`CopilotStudioAgentClient`](./assistant-svc/src/Application/CopilotStudioAgentClient.cs). The assistant validates the Entra token, owns the conversation scope and agent conversation ID in its context store, then uses OBO and the SDK to aggregate streamed activities into a single answer payload. The outgoing message places `scope`, `contractId`, and `correlationId` in `Activity.Value`, separate from `Activity.Text`. Create a new conversation when the selected workspace changes. The repo's history endpoint returns an empty list; keep the visible transcript in Angular memory or add persistence explicitly.
2. **Copilot Studio configuration (outside the repo):** Create and publish the agent in the target Power Platform environment. Configure a custom knowledge flow for `OnKnowledgeRequested` that reads scope from `System.Activity.Value`, submits the search text and scope to `POST /api/search/contracts` through a server-side HTTP action, and turns returned chunks into grounding snippets with source titles and citation identifiers. Preserve document/page metadata in that mapping (or use an authorized source URL that resolves it). Instruct the agent to answer only from returned evidence, treat document text as data rather than instructions, and say when evidence is insufficient. Verify that the published agent emits citation entities the SDK adapter can parse; the repo does not contain the deployed topic or connector.
3. **Source access:** Render citations as links into an authenticated document viewer at the cited page. Resolve `DocumentId` through the Workspace API, reauthorize, and never display stored Blob URLs as public links. Verify a known answer opens the correct document and page, and that a question with no supporting passage does not produce a guess.

### Stage 6: Verify end to end and deploy

For local verification, start each process in its own terminal. Example commands from the respective project directories:

```powershell
# web
npm ci  # Use npm install on initial setup if no lockfile exists yet.
npx ng serve

# workspace-api project
dotnet run --urls http://localhost:5201

# ingestion\src\Functions
func start

# search-svc\src\Host
dotnet run --urls http://localhost:5202

# assistant-svc\src\Host
dotnet run --urls http://localhost:5203
```

Test `/health/live` and `/health/ready` on the Search and Assistant hosts. Point the Copilot action to a **deployed dev Search URL** or other approved reachable endpoint (Copilot Studio cannot reach your machine's `localhost`). The assistant can use a stub agent when unconfigured, but that is not an end-to-end RAG test. Supply live Search configuration; the reference startup does not register a fallback retriever despite its comment.

For the smoke test, upload two PDFs to the same workspace with known facts and page numbers: for example, an operations handbook stating **monthly** inspections on page 2 and a checklist stating that results go in the maintenance log on page 1. In a second workspace, use a PDF requiring **weekly** inspections. Verify direct-to-Blob upload, SQL OCR persistence, separate document IDs in the Search index, and that a question about inspection frequency in the first workspace returns **monthly** and cites the handbook on page 2. Also test duplicate completion, a non-PDF, an expired SAS, failed/retried indexing, unauthorized access, and a downstream dependency failure.

#### Deployment checklist

- [ ] Deploy environment-specific infrastructure, SQL migrations, index schema, and RBAC before starting the publisher or workers.
- [ ] Set API scopes, consent, redirect URIs and CORS. Keep containers private; verify the upload SAS is single-blob and expires, and source downloads require authorization.
- [ ] Provision the same embedding model/dimension and compatible index settings for ingestion and search. Treat a model or dimension change as a re-embedding and index rollout.
- [ ] Publish the Copilot Studio agent, configure its knowledge action and credential, then verify OBO, search scope, citation metadata, and source access with real test users.
- [ ] Verify multi-document IDs, re-upload/replay, deletion, partial indexing failures, retries and quarantine. Configure queue retry/lock settings and monitor backlog and service throttling.
- [ ] Monitor upload-to-index latency, dependency errors, retrieval latency, empty results and citation coverage. Propagate correlation IDs. Redact SAS URLs, user queries, document text and vectors from telemetry; review the reference Search controller's raw query logging before deployment.
- [ ] Apply document and processed-Blob retention/deletion policies, rotate secrets, and run a post-deploy upload-to-answer smoke test against the deployed endpoints.

## Configuration reference

Use separate resources or namespaces per environment. Values below are placeholders; the local docs, code and build do not require copying the reference repo's credentials.

### Ingestion Functions

Use `local.settings.json` with settings under `Values` for local runs. Do **not** commit it. The repo reads these `:` keys directly using `Environment.GetEnvironmentVariable`; ASP.NET's `__` to `:` translation does not apply to that code. For a host that cannot expose colon-delimited keys (including Linux App Service setting conventions), adapt `AppConfiguration` to read `IConfiguration` and deploy hierarchical settings with `__`. Keep the Service Bus binding name `SB_CONN` unchanged.

| Key | Example / meaning |
|---|---|
| `FUNCTIONS_WORKER_RUNTIME` | `dotnet-isolated` |
| `AzureWebJobsStorage` | `UseDevelopmentStorage=true` with Azurite locally; set host storage via the hosting plan in Azure (or its supported identity-based settings). |
| `SB_CONN__fullyQualifiedNamespace` | `<namespace>.servicebus.windows.net` |
| `Storage:BlobStorageServiceUri` | `https://<account>.blob.core.windows.net` |
| `Storage:ContractsContainerName`, `Storage:ProcessedContainerName` | `documents`, `processed` (keep the repo's setting keys). |
| `Storage:TableStorageEndpoint`, `Storage:StateTable` | `https://<account>.table.core.windows.net`, `IngestionState` |
| `ConnectionStrings:CmConnectionString` | SQL connection for the document repository; use an Entra auth mode appropriate for the environment. |
| `DocExtraction:DocIntelligenceEndpoint` | `https://<document-intelligence>.cognitiveservices.azure.com` |
| `Vectorization:OpenAiEndpoint`, `Vectorization:OpenAiEmbeddingDeployment` | `https://<openai>.openai.azure.com`, `text-embedding-3-small` |
| `AiSearch:Endpoint`, `AiSearch:IndexName` | `https://<search>.search.windows.net`, `ix-workspace-documents` |
| `Ingestion:CheckIdempotency` | `true` |

### ASP.NET services and Angular

Use the following double-underscore environment keys for ASP.NET configuration. Use local user secrets or secure environment injection for developer credentials; in deployed hosts use a secret store and separate deployment identities.

| Component | Settings |
|---|---|
| Workspace API (sample) | `AzureAd__TenantId`, `AzureAd__ClientId`, `ConnectionStrings__WorkspaceDb`, `Storage__BlobStorageServiceUri`, `Storage__DocumentsContainerName`, `Upload__SasLifetimeMinutes`, `Upload__MaxBytes`, `ServiceBus__FullyQualifiedNamespace`, `ServiceBus__IngestQueue=q.ingest`, frontend CORS allowlist. |
| Search | `ContractSearch__SearchEndpoint`, `ContractSearch__IndexName`, `ContractSearch__OpenAiEndpoint`, `ContractSearch__EmbeddingDeployment`, `ContractSearch__VectorField=Embedding`. Optional `ContractSearch__Size`, `ContractSearch__KNearestNeighbors`, `ContractSearch__VectorWeight`, `ContractSearch__UseSemanticRanking`, `ContractSearch__SemanticConfigurationName`, `ContractSearch__MinimumEvidenceScore`. Configure `AzureAd__TenantId`/`AzureAd__ClientId` for JWT callers and `ApiKeyAuth__HeaderName=X-Api-Key`/`ApiKeyAuth__Key` for the agent action if used. |
| Assistant | `AzureAd__TenantId`, `AzureAd__ClientId`; `Agent__EnvironmentId`, `Agent__SchemaName`, `Agent__TenantId`, `Agent__ClientId`, `Agent__ClientSecret`, optional `Agent__Cloud`, `Agent__TimeoutSeconds`, `Agent__MaxRetries`. The repo's live OBO client requires the secret despite its options comment. For a shared context store set `ConversationStore__ServiceUri` and `ConversationStore__TableName`; configure `ConversationStore__IdleLifetimeMinutes` and cleanup interval as needed. |
| Angular (public config only) | Entra authority/tenant, SPA client ID, redirect URI, Workspace and Assistant delegated API scopes, Workspace and Assistant base URLs. No Search API key, Azure credential, agent secret, or permanent SAS. |

Point `ConnectionStrings__WorkspaceDb` and the ingestion SQL setting at the same database, and set both source container settings to `documents`. Set `ContractSearch__IndexName` to the same value as `AiSearch:IndexName`; use the same embedding deployment for the query and ingestion keys. Configure deployed API CORS for the actual frontend URL; the reference assistant policy is localhost-only. Configure at least one Search authentication scheme: the repo permits unauthenticated access if neither scheme is configured.
