# Project Organization, Search, and Memory

MotorBoy Studio uses a **curated index, not a hidden filesystem or vector database**. The source of truth for model/client discovery is `atlas/project-index.json`; the UI is the **Project Atlas** section, and the read-only API is `GET /api/atlas`.

## Resource model

Every indexed resource has a stable ID and one of five categories:

| Category | What it describes | Examples |
|---|---|---|
| `file` | Source, documentation, tests, and deployment files | `file.app`, `file.mcp`, `file.readme` |
| `data` | Browser/server storage locations and ownership | `data.shop-knowledge`, `data.finance-series` |
| `skill` | Repeatable procedures a person or model can invoke | `skill.video-teaching`, `skill.project-discovery` |
| `tool` | UI tools and API endpoints | `tool.registry`, `tool.quickjs-api` |
| `memory` | Durable notes, model artifacts, and audit stores | `memory.project-notes`, `memory.agent-durable` |

A resource should answer:

1. **What is it?** — title, description, tags.
2. **Where is it?** — `path`, `endpoint`, or `ui`.
3. **Where does it run?** — browser, serverless, static, database.
4. **What can it access?** — permissions and privacy boundary.
5. **How should a model use it?** — `modelUse`, inputs, outputs, and steps.

## Directory conventions

```text
atlas/                 curated machine-readable project map + generated inventory
assets/                browser modules and static media
api/                   serverless HTTP endpoints
core/                  server-side agent, mascot, and sandbox code
docs/                  architecture and operating guides
migrations/            durable database schema
plugins/               built-in extension manifests; no external loader
scripts/               deterministic maintenance/build scripts
tests/                 node:test regression suites
vendor/                pinned third-party source and provenance
```

Keep browser code in `assets/`, server code in `core/` or `api/`, and documentation in `docs/`. Do not put a browser module in `core/` just because its name sounds like a core feature.

The Atlas has two layers:

- **Curated metadata** explains important files, storage, skills, tools, memory, permissions, and model-use hints.
- **Generated inventory** records every eligible repository path, byte size, and discovered `motorboy.studio.*` browser storage key. It does not read file contents or browser memory values.

Run `npm run atlas:build` after adding/removing files or browser storage keys. The generator skips VCS data, dependencies, build output, and real `.env` files. Generated file entries appear in search when there is a query or the `file` filter is selected; the empty overview stays curated.

## Naming and storage

- Stable IDs use lower-case kebab case with a category prefix: `skill.game-qlearning`.
- Browser storage keys use `motorboy.studio.<domain>.<entity>.v<version>`.
- Every new persistent store must be added to `atlas/project-index.json` with its owner, contents, privacy level, and model-access path.
- Export formats include `schemaVersion` and `exportedAt`; imports must validate and bound input.
- Never place API keys, passwords, private keys, or session tokens in Atlas metadata, browser storage, or context packs.

### Current memory boundaries

- **Project Memory:** `motorboy-project-memory` IndexedDB, `memories` store, with `motorboy.studio.projectMemory.v1` as a localStorage fallback. User-authored notes and decisions. It is local-only and searchable in Atlas.
- **Shop AI Knowledge:** `motorboy-shop-ai` IndexedDB, `knowledge` store. Products, services, policies, and Customer Memory. It can be searched locally; including it in a context pack is an explicit opt-in.
- **Model artifacts:** versioned `localStorage` keys. Export from each model lab. These are not automatically shared with a server model.
- **Agent durable memory:** server-side Supabase tables when configured. It is not exposed through the public Atlas API.
- **Study knowledge:** durable server-side Supabase tables compiled from exact user-supplied, owner-allowlisted URLs. The Agent Runtime and public MCP expose read-only keyword retrieval with source URLs. Without Supabase, notes are browser-local/exported only and are not model-wide memory.
- **Mascot context:** current chat plus selected shop knowledge excerpts. It is not a claim of permanent chat memory.

## Search behavior

Atlas uses deterministic keyword scoring over title, tags, path/endpoint, description, and explicitly available memory text. It is not vector search and does not claim semantic retrieval. A model should:

1. Search `skill` first when it needs a procedure.
2. Search `tool` when it needs an executable capability.
3. Search `data` or `memory` when it needs a storage location.
4. Search `file` when it needs implementation context, including the generated path inventory.
5. Read the returned `modelUse`, `permissions`, and `privacy` fields before acting.

Server-side agents can use the allowlisted `project_index` and `project_search` tools. Public MCP clients can use `motorboy_project_index` and `motorboy_project_search`. These tools expose the same curated metadata/path inventory and never read browser storage.

Durable Study knowledge is a separate retrieval surface: `study_knowledge_search` / `study_source_list` in Agent Runtime and `motorboy_study_knowledge_search` / `motorboy_study_source_list` in MCP. These tools only read compiled server knowledge; they cannot fetch a URL or search the internet.

Example API calls:

```text
GET /api/atlas
GET /api/atlas?category=skill
GET /api/atlas?q=q-learning
GET /api/atlas?q=memory&category=data&limit=10
```

## Organization audit (2026-12-09)

**Conclusion:** the repository is now organized well enough for a model to discover files, storage, skills, tools, and memory without a filesystem-wide scan. The Atlas is an effective capability index and the Study Library adds durable source-grounded knowledge. This is not yet a high-scale semantic memory platform.

| Area | Current state | Remaining improvement |
|---|---|---|
| Files | Curated IDs plus generated path inventory; source of truth stays in Git | Run `atlas:build` in CI or a pre-commit check to prevent stale inventory |
| Data | Browser keys and server stores have owner/privacy/model-access metadata | Large CSV/video/model artifacts remain local; add explicit server upload/lifecycle only if needed |
| Skills | Stable IDs, inputs, outputs, permissions, and steps are indexed | Add versioned input/output schemas for multi-step skills |
| Tools | Browser/server boundaries and the built-in extension inventory are explicit | Keep MCP read-only; do not present built-ins as third-party plugins |
| Project Memory | Local notes are searchable and exportable in a context pack | Add optional authenticated server memory if multiple users/devices need the same notes |
| Study knowledge | Durable source URL, content hash, summary, facts, glossary, version, and run history | Add Postgres full-text/vector retrieval, tenant-aware authorization, and retention controls before large corpora or private sites |
| Model access | Agent and MCP can retrieve Study knowledge; no internet browsing tool exists | Call retrieval when relevant; do not preload every note into every prompt |

The current Study retrieval is bounded keyword scoring over the latest server records. It is suitable for a small curated library and preserves citations, but it does not claim semantic/vector search. A larger library should use chunk-level retrieval with source URLs and section anchors, then rerank a small bounded context for the model.

## Context packs

The browser can export `motorboy.project-context.v1` JSON containing:

- project and category metadata;
- selected/search-matching Atlas resources;
- Project Memory notes;
- model artifact inventory (not full artifacts by default);
- Shop AI Knowledge only when the user explicitly enables the customer-data warning.

This gives a model a bounded, inspectable context snapshot without granting it direct access to browser storage. The static MCP server can search Atlas metadata, but it cannot read browser memory.

## Adding a resource

1. Create the file/module in the correct domain directory.
2. Add a stable entry to `atlas/project-index.json` when the resource needs curated metadata.
3. Run `npm run atlas:build` to refresh file paths and browser storage-key inventory.
4. Document any new storage, permissions, and model-use hints; a discovered storage key must have curated metadata.
5. Add or update tests.
6. If the browser loads a new asset, update `sw.js` and its cache version.
7. If the capability is model-callable, add an authenticated/authorized server tool only when necessary; public MCP tools must remain read-only.
