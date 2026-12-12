# External API v1 and private file delivery

MotorBoy Studio exposes a versioned, scoped integration surface at `/api/v1`. It supports browser clients using the verified Firebase owner session and server-to-server clients using separately scoped API keys. Durable records, audit events, and per-credential rate limits use the existing private Supabase service-role connection. Files stay in a private Google Cloud Storage bucket; the API only issues short-lived, tenant-bound upload and download capabilities.

The contract is [OpenAPI 3.1](./api-v1.openapi.json), also served at `GET /api/v1/openapi.json`.

## Safe-by-default deployment

The external data routes are fail-closed until their dependencies are provisioned:

1. Apply [`migrations/0010_external_integrations.sql`](../migrations/0010_external_integrations.sql) to the Supabase project configured by `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The service-role key must remain server-only. The migration enables RLS, grants no `anon` or `authenticated` access, and exposes only scoped server-side RPCs.
2. Configure server-side `MOTORBOY_API_KEYS_JSON` entries (for machine clients), or configure Firebase Admin identity plus the exact owner email (for browser Firebase ID tokens). No API key is issued by a public endpoint.
3. Set `MOTORBOY_API_CORS_ORIGINS` to a comma-separated list of exact trusted HTTPS origins. Do not use `*`, `null`, paths, or broad subdomain patterns. Same-origin requests work without this list. Server-to-server callers normally omit `Origin`.
4. For files, create a **new private bucket** dedicated to these integrations and set `MOTORBOY_INTEGRATION_STORAGE_BUCKET`. Do not point it at the existing `ecu-files` bucket. Configure bucket CORS for only the same trusted web origins; an example is [`storage-cors.example.json`](./storage-cors.example.json).
5. Give the server's Firebase Admin service identity only the Storage object access and signing permissions needed for that dedicated bucket. Use the platform's workload identity/application credentials where available; otherwise store the service-account email/private key only in the deployment secret store (`FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`). Set `FIREBASE_ADMIN_PROJECT_ID` and `MOTORBOY_FIREBASE_OWNER_EMAIL` for owner-token validation.
6. `GET /api/v1/health` reports whether the required environment is configured (booleans only; it never returns credentials or bucket names). Then make a scoped request to verify the migrated tables/RPCs are reachable; configuration status is not a live database probe.

`npm run dev` loads `.env` locally. `.env` is ignored by Git.

### Environment variables

| Variable | Purpose |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Private durable resource rows, atomic write/audit RPCs, and distributed per-key rate limits. |
| `MOTORBOY_API_KEYS_JSON` | Server-only JSON array of API-key IDs, tenant/project IDs, SHA-256 secret hashes, scopes, and limits. |
| `MOTORBOY_API_CORS_ORIGINS` | Exact comma-separated HTTPS browser origins allowed by API CORS. |
| `FIREBASE_ADMIN_PROJECT_ID` | Firebase Auth project whose ID tokens are verified. |
| `MOTORBOY_FIREBASE_OWNER_EMAIL` | Exact verified owner email allowed to use Firebase-token authentication. |
| `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` | Optional service-account credentials; leave unset when using ADC/workload identity. Newlines in the private key may be encoded as `\n`. |
| `MOTORBOY_INTEGRATION_STORAGE_BUCKET` | Dedicated private Storage bucket used for integration uploads/downloads; required to enable `/files`. |

## Server-to-server API keys

Create a unique secret for each integration. The token is shown once; the server stores only its SHA-256 hash. Scope each token to the minimum required resources and assign a tenant `projectId`. Different project IDs cannot see one another's rows or files.

Example one-time generator (run in a trusted local shell, then copy the generated token to the partner's secret manager and the JSON value to Vercel's server-side environment settings):

```sh
node <<'NODE'
const { randomBytes, createHash } = require('node:crypto');
const id = 'parts-readonly';
const projectId = 'shop-a';
const scopes = ['inventory:read'];
const secret = randomBytes(32).toString('base64url');
const secretHash = createHash('sha256').update(secret).digest('hex');
console.log('TOKEN (copy once):', `mb_${id}.${secret}`);
console.log('MOTORBOY_API_KEYS_JSON:', JSON.stringify([
  { id, projectId, secretHash, scopes, rateLimitPerMinute: 60 }
]));
NODE
```

Append additional objects to the environment JSON array when adding keys. IDs must be unique. The token is sent as `Authorization: Bearer mb_<id>.<secret>`. Never put it in browser JavaScript, a public repository, URL/query string, logs, or a client-side Firebase configuration. Rotate a key by replacing its hash and securely issuing a new secret; removing an entry revokes it. Limits are 1–600 requests per minute per credential and are enforced in Supabase across serverless instances.

## Browser and Node clients

The browser helper is [`assets/motorboy-api-client.js`](../assets/motorboy-api-client.js). It keeps credentials in memory and never writes tokens to web storage. The existing Firebase Cloud controller exposes `getIdToken()` only after verifying the signed-in user is the configured owner.

```html
<script src="/assets/firebase-cloud.js"></script>
<script src="/assets/motorboy-api-client.js"></script>
<script>
  const api = MotorBoyApi.MotorBoyApiClient.fromFirebaseCloud({
    baseUrl: window.location.origin
  });

  // The user must already be signed in with the verified owner Google account.
  const page = await api.list('commerceItems', { limit: 25 });
  const created = await api.create('commerceItems', {
    partName: 'Wave front brake pad',
    supplier: 'Example supplier',
    costPrice: 120,
    sellPrice: 190,
    stockQty: 4
  });
</script>
```

A Node service can use the same client module (or ordinary `fetch`) and load its API token from its own secret manager:

```js
const { MotorBoyApiClient } = require('./assets/motorboy-api-client.js');
const api = new MotorBoyApiClient({
  baseUrl: process.env.MOTORBOY_API_BASE_URL,
  getAccessToken: async () => process.env.MOTORBOY_API_TOKEN
});
const inventory = await api.list('commerceItems', { limit: 50 });
```

The helper uses bearer headers, `credentials: omit`, `cache: no-store`, and redirect rejection. For a browser hosted on another origin, configure that exact origin in the API CORS list **and** the private bucket CORS policy. The browser's Content Security Policy must also allow `connect-src` to the API and Storage origins.

## Routes and data boundaries

All resource records are partitioned by the authenticated project ID, use strict allowlisted schemas, and carry server-assigned `createdAt`, `updatedAt`, and a monotonically increasing `revision`. Unknown fields—including caller-supplied ownership, timestamps, and revision values—are rejected. `PUT` replaces the record; the server compares the revision it read against the current durable row so simultaneous updates return `409 revision_conflict` instead of silently overwriting one another.

| Resource | Scopes | Notes |
|---|---|---|
| `shopKnowledge` | `shop:read`, `shop:write` | Product/service/policy knowledge. `recordType: "memory"` requires the additional `customer:read` / `customer:write` scope. |
| `studyNotes` | `study:read`, `study:write` | Compiled notes and summary text. |
| `studySources` | `study:read`, `study:write` | HTTPS source metadata only. Creating or updating a URL never fetches, crawls, redirects, or schedules it. |
| `workbenchProgress` | `workspace:read`, `workspace:write` | One `default` record with bounded completed-step IDs. |
| `commerceItems` | `inventory:read`, `inventory:write` | Supplier, price, and quantity records. |
| `creativeAssets` | `creative:read`, `creative:write` | Text metadata and prompts only; binary files use `/files`. |
| `agentEvals` | `eval:read`, `eval:write`, `eval:approve`, `eval:archive` | Create immutable `evaluated` runs; approve/archive transitions cannot rewrite samples. Archive is terminal. |
| Project Atlas | `catalog:read` | Curated read-only project metadata; no source-file contents. |
| Private files | `files:read`, `files:write`, `files:delete` | Tenant-private signed uploads/downloads with exact size, content-type allowlist, short expiry, and object verification. |

Core calls:

```text
GET    /api/v1/resources
GET    /api/v1/resources/{resource}?limit=50&offset=0
GET    /api/v1/resources/{resource}/{id}
POST   /api/v1/resources/{resource}          { "id"?: "...", "record": { ... } }
PUT    /api/v1/resources/{resource}/{id}     { "record": { ... } }
DELETE /api/v1/resources/{resource}/{id}
GET    /api/v1/catalog?q=workbench&limit=20
```

Pagination is bounded (`limit` 1–100, `offset` 0–100,000). Each list response includes `page.hasMore` and `page.nextOffset`. API errors use `{ "ok": false, "error": { "code": "..." }, "requestId": "..." }`; `X-Request-Id` is also returned. `429` includes `Retry-After` and rate-limit headers. Responses are `no-store`.

### File upload and delivery

1. `POST /api/v1/files` with `{ "name", "contentType", "sizeBytes" }` returns a file ID and short-lived Google Cloud Storage signed POST policy.
2. Submit a `FormData`/multipart POST to the returned `upload.url`, append every `upload.fields` entry exactly, then append the file as `file`. Do not add a bearer token to this Storage request.
3. `POST /api/v1/files/{id}/complete` verifies the uploaded object's tenant metadata, generation, exact size, and content type.
4. `GET /api/v1/files/{id}/download` returns a generation-verified signed download URL that expires after 60 seconds and forces `Content-Disposition: attachment`. `MotorBoyApiClient.uploadFile(file)` and `downloadFile(id)` implement this sequence.
5. `DELETE /api/v1/files/{id}` requires `files:delete` and removes the object and metadata.

Allowed upload types are JPEG, PNG, WebP, AVIF, and PDF; files must be 1 byte–10 MiB. SVG/HTML, public ACLs, caller-chosen bucket paths, and permanent/public links are not supported. A pending object is not listed as downloadable until completion succeeds. Signed links are bearer capabilities: do not log or share them, and keep the private bucket private. For a production CDN/custom domain, place an authenticated edge in front of this private storage; do not make the bucket public or point this API at `ecu-files`.

## Auditing and high-impact exclusions

Authenticated list/read operations write a durable, redacted audit row. Mutations and their success/conflict audit events are recorded atomically in the same Supabase transaction. Audit entries contain request ID, tenant, pseudonymous principal, operation, resource/record ID, outcome, HTTP status, and bounded/redacted metadata—not bearer tokens, API secrets, file contents, prompts, or note summaries. The API fails closed when required persistence/audit operations are unavailable.

This API deliberately does **not** provide Honda ROM READ, DTC CLEAR, ECU WRITE/FLASH, ROM WRITE, arbitrary tools/commands, raw repository reads, or access to the existing private `ecu-files` bucket. There is no public write endpoint or wildcard CORS mode. The Honda K-Line hardware safety gate remains unchanged.

## Integration test/dev workflow

```sh
npm test
npm run build
```

The integration API tests use injected auth, Supabase-store, and Storage fakes; they cover cross-tenant isolation, scopes, CORS, durable audit behavior, optimistic concurrency, safe Study metadata, private-file verification, and browser-client requests. No deployed Firebase/Supabase bucket access or physical Honda hardware is exercised by those tests.
