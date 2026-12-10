# MotorBoy Studio Backend Foundation

## Deployment model

- Frontend remains a static PWA on Vercel.
- API routes under `api/` run as Vercel Node.js Functions.
- PostgreSQL is the source of truth for structured mechanic knowledge.
- Search starts with PostgreSQL full-text search plus substring fallback for Thai text. Add pgvector only after measuring retrieval quality and selecting an embedding model.
- The API is a server-to-server boundary. Do not expose database credentials or the tool API key to browser JavaScript.

## Tool-calling flow

1. The trusted MotorBoy Shop server requests `GET /api/v1/tools` with its Bearer key.
2. It passes the returned `tools` array to the model as function tools.
3. When the model returns a function call, the Shop server parses its JSON arguments and posts `{ "tool_name": "search_mechanic_knowledge", "arguments": { "query": "Wave 125", "limit": 5 } }` to `/api/v1/tools/execute`.
4. The Shop server returns the API result to the model as the matching function-call output.
5. Never put the Bearer key in browser JavaScript or a mobile APK.

The `policies` list is descriptive metadata; the server-side allowlist and input validator are the actual enforcement points. The `tool_registry` database table is reserved for a future admin control plane and does not override code-level permissions yet.

## Implemented routes

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | No | Readiness and database connectivity |
| GET | `/api/v1/tools` | Bearer | OpenAI-compatible function tool schemas |
| POST | `/api/v1/tools/execute` | Bearer | Execute only server-allowlisted tools |
| POST | `/api/v1/knowledge/search` | Bearer | Search published knowledge |
| POST | `/api/v1/knowledge/documents` | Tool Bearer | Create a draft for review |
| GET | `/api/v1/knowledge/review-queue` | Review key | List pending drafts |
| POST | `/api/v1/knowledge/review` | Review key | Publish or reject a draft |

All API responses use `Cache-Control: no-store`. Writes create drafts only. No route can execute shell commands, arbitrary SQL, ECU commands, or publish knowledge.

## CORS behavior

Same-origin requests are accepted automatically. Cross-origin requests require an exact match in `MOTORBOY_ALLOWED_ORIGINS`; wildcard origins are not supported. Requests without an Origin header are intended for server-to-server clients.

## Required Vercel environment

- `DATABASE_URL`: dedicated PostgreSQL connection string.
- `MOTORBOY_TOOL_API_KEY`: high-entropy server-to-server bearer token.
- `MOTORBOY_KNOWLEDGE_REVIEW_KEY`: a different high-entropy key reserved for human knowledge review; never provide it to the AI runtime.
- `MOTORBOY_ALLOWED_ORIGINS`: optional comma-separated exact origins if browser-origin access is intentionally enabled. Keep empty for server-to-server calls.

Set secrets in Vercel Project Settings, not in GitHub files or frontend code. Rotate the API key if it is exposed. Use separate keys per environment.

## Database setup

Review and apply `database/migrations/001_initial_schema.sql` to a dedicated PostgreSQL database. Use a restricted database role for the application. The application role should not own the database or have permission to create extensions, roles, or schemas.

## Tool safety model

- The model may select only tools returned by the authenticated registry.
- Tool names and input schemas are server-owned; never accept executable code or SQL from the model.
- The model receives strict JSON schemas and can invoke only `search_mechanic_knowledge` or `submit_knowledge_draft`.
- Knowledge writes are drafts and require human review before publication. The review queue and publish/reject endpoint require a separate admin key.
- Keep destructive operations out of the AI tool surface.
- Add per-client scopes, rate limiting at the edge, and a persistent key-management service before production multi-user use.

## Known limits in this foundation

- Authentication currently uses one shared bearer key. It is a bootstrap for trusted server-to-server integration, not multi-tenant identity.
- No automatic knowledge publication, file ingestion, embeddings, customer memory, or job runner is enabled.
- Full-text search is keyword-based and is not semantic RAG.
- Vercel function memory is not a durable rate limiter.
- Health checks reveal only database readiness, never connection details.

## Security testing workflow

- Push/PR: Node syntax checks, security unit tests, production dependency audit, and CodeQL JavaScript analysis.
- Manual DAST: run `.github/workflows/security-dast.yml` against the owned MotorBoy Studio Vercel hostname. It is a passive OWASP ZAP baseline; it does not run active exploit tests and is not triggered automatically.

## Verification

Run:

```bash
npm install
npm run check
npm test
npm run audit
```

Apply the migration in a non-production database first and test backup/restore before using real workshop records.


## RCMB website code tools

The backend exposes three additional GitHub tools for the MotorBoy AI shop runtime:

- `github_list_files`: list files in the configured website repository.
- `github_read_file`: read a source file.
- `github_write_file`: create or update one file and commit it directly to `rcmb-shop`.

The repository and branch are constants in the server implementation: `sirisakboy/motorboy-ai-auto-api-trading` and `rcmb-shop`. The model cannot provide a repository or branch name. There is no delete-file, shell, arbitrary Git, merge, or deploy tool.

Writes are limited to 100 KB per file and require an expected blob SHA for updates to prevent lost updates. Environment files, deployment configuration, migrations, agent policy, and GitHub Actions workflows are protected from writes. Environment secret files are also excluded from reads and listings. All GitHub calls are server-side and require `MOTORBOY_GITHUB_TOKEN`.

Use a fine-grained GitHub token restricted to this one repository with Contents: Read and write. Never expose it to browser JavaScript, PWA storage, or Android resources. Before enabling it, configure GitHub rules for `main` so changes require a reviewed pull request and passing checks; the GitHub token itself is repository-scoped, not branch-scoped. The API's fixed branch target is an additional guard, not a replacement for main-branch protection.

Direct AI commits to `rcmb-shop` do not merge or deploy. GitHub Actions runs CI on each push. A human reviews a later pull request before any merge to `main`.
