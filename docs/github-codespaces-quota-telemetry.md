# GitHub Codespaces quota telemetry contract

## Purpose

This module is the fail-closed quota decision layer for the GitHub Codespaces sandbox. It does not call GitHub APIs, provision Codespaces, or claim that account usage has been connected.

## Trusted snapshot contract

A future account-level telemetry adapter must produce a snapshot with:

- provider `github-codespaces`;
- verified GitHub Free personal-account plan and account ownership;
- a source URL using HTTPS;
- verification timestamp and the active monthly billing-cycle boundaries;
- the published limits in native units: 120 compute core-hours and 15 GB-month storage;
- measured usage for both compute core-hours and storage GB-months.

The adapter is responsible for authenticating the account, obtaining current billing-cycle usage from an authoritative GitHub account source, and setting `status: "verified"` only after every field is confirmed. A manually typed or estimated usage value must not be marked verified.

## Guard behavior

`evaluateCodespacesQuota()`:

- rejects organization-owned or unverified accounts;
- rejects missing, stale, future-dated, or out-of-cycle snapshots;
- rejects changed reference limits or missing resource dimensions;
- calculates independent 90% caps: 108 core-hours and 13.5 GB-month;
- includes the requested job estimate before approval;
- blocks when either resource reaches its cap;
- rejects cap overrides above 90%.

At a 2-core machine size, the compute cap represents 54 active machine-hours. Storage is tracked separately in GB-months and must never be converted into compute time.

## Activation gate

This is a pure validation and decision module. It is not a live telemetry connector. Until a trusted account-level adapter is implemented and integration-tested, the router must continue to treat Codespaces entitlement and quota as unverified and deny Codespaces execution.

No paid overage, automatic upgrade, or automatic resource provisioning is permitted.
