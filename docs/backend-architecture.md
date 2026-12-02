# MotorBoy Studio Backend Foundation

## Deployment model

- Frontend remains a static PWA on Vercel.
- API routes under `api/` run as Vercel Node.js Functions.
- PostgreSQL is the source of truth for structured mechanic knowledge.
- Search starts with PostgreSQL full-text search plus substring fallback for Thai text. Add pgvector only after measuring retrieval quality and selecting an embedding model.
- The API is a server-to-server boundary. Do not expose database credentials or the tool API key to browser JavaScript.

## Implemented routes

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | No | Readiness and database connectivity |
| GET | `/api/v1/tools` | Bearer | OpenAI-compatible function tool schemas |\n| POST | `/api/v1/tools/execute` | Bearer | Execute only server-allowlisted tools |
| POST | `/api/v1/knowledge/search` | Bearer | Search published knowledge |
| POST | `/api/v1/knowledge/documents` | Bearer | Create a draft for review |

All API responses use `Cache-Control: no-store`. Writes create drafts only. No route can execute shell commands, arbitrary SQL, ECU commands, or publish knowledge.

## CORS behavior\n\nSame-origin requests are accepted automatically. Cross-origin requests require an exact match in `MOTORBOY_ALLOWED_ORIGINS`; wildcard origins are not supported. Requests without an Origin header are intended for server-to-server clients.\n\n## Required Vercel environment

- `DATABASE_URL`: dedicated PostgreSQL connection string.
- `MOTORBOY_TOOL_API_KEY`: high-entropy server-to-server bearer token.
- `MOTORBOY_ALLOWED_ORIGINS`: optional comma-separated exact origins if browser-origin access is intentionally enabled. Keep empty for server-to-server calls.

Set secrets in Vercel Project Settings, not in GitHub files or frontend code. Rotate the API key if it is exposed. Use separate keys per environment.

## Database setup

Review and apply `database/migrations/001_initial_schema.sql` to a dedicated PostgreSQL database. Use a restricted database role for the application. The application role should not own the database or have permission to create extensions, roles, or schemas.

## Tool safety model

- The model may select only tools returned by the authenticated registry.
- Tool names and input schemas are server-owned; never accept executable code or SQL from the model.\n- The model receives strict JSON schemas and can invoke only `search_mechanic_knowledge` or `submit_knowledge_draft`.
- Knowledge writes are drafts and require human review before publication.
- Keep destructive operations out of the AI tool surface.
- Add per-client scopes, rate limiting at the edge, and a persistent key-management service before production multi-user use.

## Known limits in this foundation

- Authentication currently uses one shared bearer key. It is a bootstrap for trusted server-to-server integration, not multi-tenant identity.
- No automatic knowledge publication, file ingestion, embeddings, customer memory, or job runner is enabled.
- Full-text search is keyword-based and is not semantic RAG.
- Vercel function memory is not a durable rate limiter.
- Health checks reveal only database readiness, never connection details.

## Verification

Run:

```bash
npm install
npm run check
npm test
npm run audit
```

Apply the migration in a non-production database first and test backup/restore before using real workshop records.
