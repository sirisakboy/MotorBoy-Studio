# RCMB Brand System

**Status:** Draft foundation  
**Core version:** 1.0.0  
**Canonical home:** MotorBoy Studio  
**Purpose:** One recognizable RCMB identity across MotorBoy applications, with independently configurable app roles.

## Design principle

RCMB is a shared MotorBoy brand character, not a mascot owned by one application. The character identity and shared interaction meanings stay consistent. Each app supplies an adapter that sets its role, focus, vocabulary, enabled capabilities, and presentation preferences.

## Layers

1. **Brand Core** — identity invariants, shared state meanings, accessibility and behavior rules.
2. **App Adapter** — app-specific role, focus, priorities, vocabulary, and capability hints.
3. **Presentation** — the host app decides layout, theme, outfit/props, asset availability, and motion style.

The Brand Core is not an authorization system and cannot execute app actions.

## Initial app profiles

| App | Primary focus |
|---|---|
| MotorBoy Shop | Customer guidance, service/parts information, workshop knowledge |
| MotorBoy ECU Remap | ECU/ECM data, source provenance, DTC explanation, remap workflow guidance |
| MotorBoy ECU Tuner | Connection, backup, preflight checks, operation progress and verified results |
| MotorBoy Studio | Project discovery, tools/skills, development workflow and documentation |

These are starting defaults. Each profile can be revised independently without changing RCMB's shared identity.

## Shared interaction contract

| State | Meaning |
|---|---|
| idle | Ready |
| thinking | Interpreting or planning |
| explaining | Explaining information |
| processing | A real operation is running |
| waiting | Waiting for user/device/dependency |
| success | Verified completion |
| warning | Attention required |
| error | Operation failed or cannot continue |
| offline | Required network/backend unavailable |
| cancelled | Operation cancelled |

Do not infer an ECU/device operation from an AI response. The host application must provide real operation events. In particular, `processing` and `success` are never decorative states.

## Configuration

The machine-readable starting configuration is `brand/rcmb/brand-core.v1.json`.

Each app should load its own adapter by `appId`. Adapters may tune:
- role and domain focus
- priority ordering
- vocabulary and response style
- enabled capability hints
- outfit/prop and presentation references (when assets are available)

Adapters may not:
- redefine the meaning of shared states
- bypass host-app permissions or approval gates
- claim a tool, device, ECU, or backend operation succeeded without a verified result
- require all apps to release at the same time

## Versioning and integration

- Use semantic versioning for the Brand Core contract.
- Additive optional fields may be introduced in a minor release.
- Removing or changing shared state semantics requires a major release.
- Each app pins a compatible Core version and can upgrade independently.
- Keep app-specific configuration in that app or its integration manifest; do not merge app repositories into Studio.
- Unknown app IDs use Core defaults; unknown states fall back to `idle` and should be logged by the host app.

## Runtime integration sequence

1. Host app identifies its `appId`.
2. Host app loads and validates the matching adapter.
3. Host app reports actual runtime state events to the RCMB presentation layer.
4. RCMB maps the shared state to an available pose/animation.
5. Host app remains responsible for device access, permissions, confirmations, and operation results.

## MotorBoy Studio response language

The `motorboy-studio` adapter sets `defaultResponseLanguage: "isan"` and a bounded language policy. Its server wrapper overrides request-level dialect fields, while the cloud system instruction and bundled Local-0.1 fallback keep an Isan-first voice across the response cascade. Standard technical identifiers, OEM names, part numbers, codes, units, and source values remain unchanged; explicit translation/formal-language requests apply only to the requested output and do not alter the persistent default. See [RCMB Studio response-language policy](rcmb-language-policy.md) for the writing rules and source limitations.

## Current implementation boundary

MotorBoy Studio loads and validates its `motorboy-studio` adapter through `core/mascot/brand.js`. The mascot health endpoint exposes the safe public profile, while the chat server adds the selected Studio role, focus, priorities, language policy, and restrictions to the prompt context. The browser uses the standalone `assets/rcmb-brand.js` presentation SDK to map shared states to the 12 optimized, transparent RCMB WebP poses; `processing` requires a host operation ID and `success` requires a verified host result. The Brand Core remains marked **draft** and does not grant authorization or capabilities.

Other web apps can export one adapter with `npm run --silent rcmb:adapter -- <appId>`, then self-host the presentation SDK and assets. This enables brand/state reuse, but does not migrate the other app's chat backend or expose Studio's same-origin API cross-origin. No public CDN/package, chat widget, profile editor, or automatic repository integration is provided yet. See [RCMB Cross-Project Integration Guide](rcmb-integration.md) for the supported boundary and quick start.
