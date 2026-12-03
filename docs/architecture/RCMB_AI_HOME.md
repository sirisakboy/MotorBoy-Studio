# RCMB AI Home — Service and Data Boundary

Status: Phase 1 blueprint. This branch starts from `feat/ai-tools-backend-foundation` so the existing backend foundation is retained. This document is not evidence of a deployed runtime, database, object store or sandbox.

## Mission

MotorBoy-Studio is the private home and operating environment of RCMB AI. It owns mechanic knowledge, repair case analysis, private media, retrieval, tool governance, evaluation, review and controlled execution. It is designed to serve MotorBoy Shop and future independent projects through stable, versioned APIs.

The Studio Console is an administration/workspace UI. It is not itself the AI model, database, media store, shell or sandbox.

## Target service topology

```text
MotorBoy Shop Pages Functions ----Future technician / project APIs ---+--> RCMB AI API Gateway
Studio Admin Console --------------/       |
                                           |-- Identity + scoped service auth
                                           |-- Case / Knowledge API
                                           |-- PostgreSQL: canonical AI records
                                           |-- Private object storage: photos/audio/video/docs
                                           |-- Queue / Workflow: ingestion and analysis jobs
                                           |-- Retrieval: full-text + embeddings/vector index
                                           |-- Model/provider adapters
                                           |-- Evaluation + human review
                                           |-- Isolated sandbox runner (separate trust boundary)
                                           |-- Audit / metrics / rate limits
```

## Data owned by RCMB AI

- Repair cases: symptoms, vehicle context, technician observations, diagnostic readings, hypotheses, evidence, verified cause, repair outcome and follow-up.
- Private analysis media: images, engine audio, video and documents; object metadata, checksums, retention and access policy.
- AI runs: model/provider/version, prompt/template version, tool calls, citations/evidence, confidence/uncertainty, result and latency/cost metadata.
- Mechanic knowledge: repair procedures, special techniques, wiring/ECU/sensor facts, diagnostic trouble codes, source provenance and version history.
- Evaluation: technician feedback, correctness labels, test cases, regressions and quality scores.
- Governance: tool registry, scoped permissions, approvals, audit logs, review queue and publication history.

Do not store Shop stock balances, invoices, payments or customer master records as Studio-owned entities. Keep only pseudonymous references needed to link an analysis to a Shop repair job.

## Database and media separation

- Keep a dedicated PostgreSQL database for RCMB AI. Never reuse Shop D1 or Shop credentials.
- Existing foundation provides a useful start: PostgreSQL pool, allowlisted tools, draft/review workflow, audit table and full-text search.
- Extend the schema for `repair_cases`, `media_assets`, `analysis_runs`, `analysis_evidence`, `knowledge_sources`, `knowledge_versions`, `embeddings`/vector references, `evaluations`, `feedback`, `tool_permissions`, `approval_events` and `audit_logs`.
- Use private object storage dedicated to RCMB AI (a separate private R2 bucket/account boundary is viable if the service runs on Cloudflare; otherwise use private object storage attached to the dedicated runtime). Do not mix Shop product media and diagnostic evidence.
- PostgreSQL stores object keys and metadata, not large binary media. Never place media base64 in D1/Postgres rows.
- Use short-lived signed upload/download URLs, content validation, checksum, size caps, malware/content scanning where appropriate, and retention/deletion controls.

## Analysis pipeline

1. Shop requests a case using a versioned API and a pseudonymous Shop job reference.
2. Studio creates a case and returns an upload session with short-lived, case-scoped media upload grants.
3. Media is stored privately; an upload-complete event starts an asynchronous workflow.
4. Pipeline validates media, extracts safe metadata, transcribes audio or samples video as appropriate, and records each derived artifact with provenance.
5. Analysis workers call approved model/provider adapters and read only the case context and authorized knowledge.
6. Result includes hypotheses, evidence references, confidence/uncertainty, recommended verification steps and an explicit note that AI output is advisory.
7. Technician feedback/outcome is stored separately from model output.
8. Only an explicit approved curation action can convert a case or selected facts into a versioned knowledge draft.

## Learning and knowledge governance

“Learning over time” means accumulating verified cases, feedback, evaluations, approved knowledge and retrieval-index updates. It does not mean silently retraining, changing model weights, rewriting prompts or publishing unreviewed facts.

- New information enters as `draft` or `in_review`.
- A human reviewer checks source, evidence, duplication, privacy and safety.
- Publish creates an immutable knowledge version and updates the retrieval index.
- Rollback restores a prior published version and records the action.
- Evaluation sets run before and after prompt, model, tool or retrieval changes.
- Customer-identifying data is excluded or redacted before a case is considered for reusable knowledge.

## Tool and sandbox security

- Keep the current allowlisted tool registry and strict argument validation; expand only through reviewed tool definitions.
- Never give the model unrestricted shell, database credentials, host filesystem access, Cloudflare account credentials or unrestricted network access.
- If code execution is required, run it in a separate ephemeral sandbox with CPU/memory/time/disk limits, no privileged mounts, default-deny egress, scoped short-lived credentials and disposable filesystem.
- Sandbox output is untrusted input. Validate and sanitize it before it reaches APIs, databases or technician UI.
- A sandbox is a separately deployed capability; a dashboard label or terminal mockup is not a sandbox.
- Human approval is mandatory for writes, external side effects, knowledge publication and any tool that can change a vehicle/ECU or physical equipment.

## API and project extensibility

- Expose versioned APIs, e.g. `/api/v1/cases`, `/api/v1/media/upload-sessions`, `/api/v1/analysis`, `/api/v1/knowledge/search`, `/api/v1/knowledge/drafts`, `/api/v1/knowledge/reviews`, `/api/v1/tools`.
- Each client/project gets a distinct service identity, scope, rate limit and audit actor. Do not share one global bearer key with every future app.
- Use idempotency keys for case creation, upload completion and asynchronous job submission.
- Publish versioned event contracts such as `case.analysis.completed.v1` and `knowledge.version.published.v1`; events carry identifiers and versions, not private media or full customer data.
- The Studio Console calls authenticated Studio admin APIs. Shop calls the Shop BFF, which calls Studio server-to-server. Neither browser nor Android APK contains Studio secrets.

## Hosting recommendation

Keep the existing backend foundation as a starting point, not as a reason to force the final runtime onto one provider. The current Vercel Functions + PostgreSQL approach is practical for the initial API and knowledge CRUD. The current PR documentation correctly notes that Production is only a static mirror until Functions, secrets and database are actually deployed.

For the sandbox and long-running media analysis, use a separate isolated worker/runtime (Cloudflare Queues/Workflows + a supported sandbox service, or a dedicated container/VPS runner). Do not try to keep long-running jobs inside a short-lived request handler. Choose the runtime after a small staging proof verifies limits, private networking, storage and cost.

## Current foundation status and gaps

The backend branch already includes:
- API health/readiness, bearer authentication and request validation.
- Allowlisted tool discovery/execution.
- PostgreSQL schema for vehicle/ECU/sensor references, diagnostic codes, repair procedures, knowledge documents/chunks, tool registry and audit logs.
- Knowledge drafts, review queue, publish/reject flow and PostgreSQL full-text search.
- CI/security tests and a passive DAST workflow definition.

Still required before real use:
- Merge/rebase decision and explicit promotion of this branch; currently it is not `main`.
- Real environment provisioning, database migration and staging deployment.
- Separate service identities/scopes, persistent rate limiting and tenant/project authorization.
- Private media bucket, upload grants and lifecycle controls.
- Case/analysis schema, asynchronous jobs, provider adapters and evidence-linked outputs.
- Semantic retrieval/embeddings and evaluation harness.
- A real isolated sandbox runtime and operational monitoring.
- Shop BFF integration and end-to-end authorization tests.

## No client persistence and privacy

- Studio web UI stores no case data, analysis results, media, knowledge drafts or secrets in localStorage, IndexedDB, Cache API or service-worker caches.
- Service worker may cache only static public app-shell assets. All API paths, authenticated content and private media bypass cache and use `Cache-Control: no-store`.
- Use volatile in-memory UI state; refresh/reconnect fetches canonical server state.
- Offline state is explicit and read/write actions are unavailable. No offline queue.
- Browser/OS may hold temporary in-memory buffers during media selection and upload; the application must not intentionally persist those files on-device.

## Delivery sequence

1. Preserve the current console and backend foundation; establish a dedicated RCMB AI branch and architecture tests.
2. Deploy a non-production API + isolated PostgreSQL; verify auth, health, migration, tool allowlist and review workflow.
3. Add private media storage and case-scoped upload sessions.
4. Add async media processing and analysis run records.
5. Add versioned knowledge ingestion, retrieval, evaluation and feedback.
6. Add sandbox runner only for clearly specified tools with isolated tests and operational limits.
7. Connect Shop through server-side BFF and scoped service identity.
8. Promote to production only after end-to-end security, restore, retention and failure-mode tests.

No merge, production deployment, migration, secret creation or data transfer is authorized by this blueprint.
