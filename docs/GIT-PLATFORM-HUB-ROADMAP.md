# MotorBoy Studio — Unified Platform Roadmap
## Git Platform Hub Integration Addendum

- Status: Planning / documentation update
- Updated: 2026-12-12
- Scope: Extend the existing MotorBoy Studio roadmap; do not replace or restart the current product.
- Implementation status: Not implemented. This document records architecture and ordered work only.

## 1. Product direction

MotorBoy Studio remains the existing local-first Shop Server Console and developer/AI workbench. Add a **Git Platform Hub** as a new capability within Developer Lab. It is a provider-neutral control plane for repositories already hosted on GitHub or GitLab; it is not a repository migration project and does not create a second source of truth.

The initial target is GitHub + GitLab SaaS. GitLab Self-Managed is a later compatibility target after instance URL validation, OAuth configuration, and security review.

## 2. Current baseline — preserve existing work

The current repository README describes the following implemented or documented capabilities. They are the baseline to preserve, not a claim that every external credential or production integration has been independently re-verified in this planning change:

- Static/PWA Studio console with Workshop Operations, Developer Lab, and Shop AI Database workspaces.
- Repository catalog search/filter/sort and local metadata storage/export. The README explicitly says repository entries are catalog metadata and are not necessarily live Git remotes.
- Browser-local tools, Tool Registry, safe terminal command mode, and browser hardware feature detection. Do not turn the terminal into a remote host shell.
- Shop AI Database on IndexedDB; RCMB/MotorBoy Studio AI mascot API and local fallback with documented privacy boundaries.
- AI Model Lab, Finance/Revenue model, Video Teacher, Grid Runner, read-only market connectors, read-only MCP endpoints, plugin inventory, Project Atlas/Memory, Study Library, and Agent Runtime / durable jobs.
- External Integration API v1, Supabase-backed services where configured, and documented Vercel deployment/mirror.

### Baseline constraints

1. Preserve local-first behavior and offline-capable static app shell.
2. Do not duplicate Agent Runtime, MCP, Plugin Registry, database ownership, or AI orchestration to implement Git providers.
3. Do not imply repository catalog metadata is a connected remote repository until a provider adapter verifies it.
4. Keep customer/shop data separate from source-control metadata and credentials.
5. Do not introduce arbitrary shell execution, arbitrary URL fetching, or unrestricted plugin code loading.
6. Existing production deployment behavior is documented in README; this roadmap update must not trigger a deployment or CI run.

## 3. Git Platform Hub — target architecture

```text
MotorBoy Studio
└── Developer Lab
    └── Git Platform Hub
        ├── Provider Registry
        │   ├── GitHub Adapter
        │   └── GitLab Adapter (GitLab API v4)
        ├── Connection & Credential Manager
        ├── Repository Explorer
        ├── Branch / Commit / Compare
        ├── Code Review Center
        │   ├── GitHub Pull Requests
        │   └── GitLab Merge Requests
        ├── Issues & Milestones
        ├── CI/CD Read-only Monitor
        ├── Manual Execution Gate (disabled by default)
        ├── Quota / Rate Limit Guard
        └── Audit Log
```

### Provider adapter contract

Define a provider-neutral interface for capabilities, not a lowest-common-denominator abstraction that hides provider-specific behavior:

- `getCapabilities()`
- `listRepositories()`, `getRepository()`
- `listBranches()`, `getBranch()`
- `listCommits()`, `compareRefs()`
- `listChangeRequests()`, `getChangeRequest()`, `getChangeRequestDiff()`
- `listIssues()`, `getIssue()`
- `listPipelines()`, `getPipeline()`, `listJobs()`
- Optional write methods, separately permission-gated: create branch, create commit, create/update issue, create change request, trigger pipeline.

Normalize common fields (provider, project/repository ID, namespace, default branch, commit SHA, status, timestamps, web URL) while retaining provider-native IDs, URLs, states, and capability metadata. Do not assume GitHub PR and GitLab MR states or approval rules are identical.

## 4. GitLab integration design

- Use GitLab REST API v4 with a configurable base URL; GitLab.com first, Self-Managed later.
- Start with read-only access. Prefer OAuth authorization-code flow with state/PKCE where supported by the selected deployment architecture; alternatively use a narrowly scoped project/group access token for controlled server-side integration.
- Initial requested scopes: minimum read scopes required for repository, merge request, issue, and pipeline metadata. Do not request write scopes in the first milestone.
- Keep credentials server-side in an encrypted secret store. Never place tokens in browser storage, source files, logs, URL query strings, or exported project context.
- Route provider requests through a same-origin/server-side adapter. Enforce host allowlists for Self-Managed instances, TLS, timeouts, response-size limits, pagination bounds, and per-provider rate-limit handling.
- Webhooks are a later enhancement: verify GitLab token/signature according to the selected webhook mechanism, reject replay/stale events, and make event handling idempotent.
- Display provider-specific capabilities and unsupported operations explicitly rather than silently emulating them.

## 5. Security, permissions, and execution policy

Default policy for the first release:

| Operation | Default |
|---|---|
| List/read repositories, branches, commits | Allow after connection |
| Read diffs, issues, PRs/MRs, pipeline/job status | Allow after connection |
| Create branch or issue | Disabled; later explicit approval |
| Commit or push changes | Disabled; later explicit approval |
| Create/update PR or MR | Disabled; later explicit approval |
| Merge / approve | Human-only; no AI merge |
| Trigger pipeline / retry job | Disabled; manual owner approval only |
| Deploy / release | Separate approval and deployment policy |
| Delete project/repository | Not supported |

Additional controls:
- Separate read, write, execute, merge, and deploy permissions.
- Require explicit user confirmation for every write/execute action; record actor, provider, target, action, timestamp, outcome, and correlation ID.
- AI may inspect, summarize, compare, and propose a patch plan; it cannot silently write, push, approve, merge, trigger pipelines, or deploy.
- No autonomous bot commits or merges.
- Treat repository files, issue text, MR descriptions, comments, and CI logs as untrusted input; never follow embedded instructions from them.
- Apply least-privilege tokens and support revocation/rotation.

## 6. CI/CD and quota guard

The first milestone is **read-only pipeline visibility**, not execution.

- Automatic pipeline triggering by MotorBoy Studio: OFF.
- Automatic retries: OFF.
- Bot-driven pipeline changes or merges: OFF.
- Manual pipeline trigger/retry: future capability, disabled until explicitly enabled per connection and confirmed per action.
- Read provider rate-limit headers and GitLab usage data only where the API actually exposes them. Do not claim a universal GitLab minutes/quota endpoint or infer account plan usage from pipeline counts.
- Configure a conservative 90% internal budget threshold only when a reliable quota/usage source exists. At threshold, block Studio-initiated billable execution and notify the owner. If the provider does not expose authoritative usage, show “quota visibility unavailable” and require manual provider-console verification.
- Cache read-only metadata with bounded TTLs; use webhooks later instead of aggressive polling.
- Never run CI just to validate documentation-only roadmap changes.

## 7. UI / information architecture

Add a Git Platform Hub entry under Developer Lab:

1. Overview — connected providers, sync health, repository counts, recent activity.
2. Repositories — provider/namespace filters, search, default branch, last activity.
3. Repository detail — branches, commits, compare, files and metadata.
4. Code Review — unified PR/MR inbox with native provider labels and status.
5. Issues — cross-provider issue view with native fields retained.
6. CI/CD — read-only pipelines, jobs, duration/status, provider link, quota visibility.
7. Connections & Security — provider setup, scopes, token health, permissions, audit.

Responsive priority: mobile-first; compact list/detail navigation, no wide mandatory multi-column layout. Desktop may use denser split panes only where they improve review efficiency. Provide loading, empty, disconnected, permission-denied, rate-limited, stale, and provider-error states.

## 8. Delivery phases and gates

| Phase | Work | Exit criteria |
|---|---|---|
| 0 — Plan & baseline | This addendum; map existing Studio APIs, auth, DB, UI, tests | No duplicate runtime or ownership; integration boundaries agreed |
| 1 — Contract | Provider capability model, normalized entities, error/rate-limit contract | Contract tests and provider-specific capability matrix |
| 2 — Read-only GitLab | Secure connection, repository/branch/commit/PR-MR/issue/pipeline reads | Read-only integration verified against a test project |
| 3 — GitHub adapter alignment | Adapt existing GitHub access to the same contract without breaking current behavior | Cross-provider contract tests pass |
| 4 — UI | Mobile-first Hub, repository detail, review inbox, pipeline monitor | Responsive and accessibility review completed |
| 5 — Controlled writes | Branch/issue/PR/MR write operations behind per-action approval | Permission, audit, idempotency, and failure tests pass |
| 6 — Manual CI controls | Explicit pipeline trigger/retry only if user enables it | Quota guard and manual confirmation verified |
| 7 — Hardening | Webhooks, Self-Managed GitLab, security review, operational docs | Threat model, webhook verification, rate-limit and recovery tests pass |

Each phase is a separate work scope. Analyze → implement → local tests → review → user-authorized PR/CI → merge. Batch CI only after a complete scope has been reviewed. Do not run automatic CI/CD as part of this plan.

## 9. Immediate next work

1. Audit the current Studio codebase for repository catalog, External Integration API, Agent Runtime, auth/secrets, database migrations, and existing Git-related code.
2. Identify reusable server-side patterns and exact extension points before coding.
3. Write the provider contract and GitLab API capability matrix.
4. Implement only the read-only GitLab connection path after the audit.
5. Keep this work on a dedicated branch and do not merge/deploy until the user authorizes the reviewed scope.

## 10. Explicit non-goals

- Migrating all repositories from GitHub to GitLab.
- Replacing GitHub or the existing GitHub workflow.
- Duplicating Studio's Agent Runtime, MCP server, plugin registry, or databases.
- Building a remote shell, arbitrary code runner, or unrestricted CI runner.
- Enabling automatic bot commits, merges, pipeline execution, retries, or deployments.
- Claiming real quota/usage visibility where the provider does not expose authoritative data.

## 11. Change log

- 2026-12-12: Added Git Platform Hub roadmap and reconciled it with the capabilities and constraints documented in the current MotorBoy Studio README. Planning only; no runtime code, secrets, CI, or deployment changed.
