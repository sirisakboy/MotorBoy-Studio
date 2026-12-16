# RCMB Cross-Project Integration Guide

- **Scope:** Reuse RCMB's visual identity and verified interaction-state hooks in another MotorBoy web app.
- **Brand Core:** `1.0.0` (**draft**) · **Presentation SDK:** `1.0.0`
- **Recommended delivery:** Copy and self-host the small browser SDK, mascot assets, and one app adapter. Keep chat/API ownership with each host app.

## Recommended integration boundary

RCMB currently has two distinct parts:

1. **Portable brand presentation** — `assets/rcmb-brand.js` plus the static files under `assets/mascot/`. It has no Studio DOM dependencies, chat, storage, API/fetch calls, or secrets. It exposes `window.RCMBBrand` with state hooks and sets only the host-selected pose image URL.
2. **MotorBoy Studio AI client/backend** — `assets/mascot.js`, `/api/mascot/chat`, and `/api/mascot/health`. These are Studio-specific: the browser client expects Studio markup and same-origin routes, and the server enriches requests with the `motorboy-studio` adapter.

For another project, reuse part 1 now and connect it to that app's own AI/device-operation layer. Do **not** copy `assets/mascot.js` expecting a drop-in widget, and do not point another origin at Studio's chat routes.

## 1. Export one app adapter

From the MotorBoy Studio repository, run:

```sh
npm run --silent rcmb:adapter -- motorboy-ecu-tuner
```

Supported IDs are `motorboy-shop`, `motorboy-ecu-remap`, `motorboy-ecu-tuner`, and `motorboy-studio`. The command prints a standalone JSON manifest to stdout and does not install files, call a server, or modify the target project. Save the output as (for example) `public/config/rcmb-adapter.json` in the host app, then review the role, priorities, vocabulary, capabilities, and restrictions before shipping it.

The adapter is context for presentation and AI behavior only. Its `capabilities` are descriptive hints, **not** grants of permission or executable tools.

## 2. Copy and serve the presentation files

Copy these from the Studio checkout into the host app's static/public directory, preserving the relative mascot paths:

```text
assets/rcmb-brand.js  -> public/assets/rcmb-brand.js
assets/mascot/        -> public/assets/mascot/
```

The complete `assets/mascot/` directory is about 1.4 MB in this checkout and contains the 12 optimized transparent RCMB poses plus legacy provider/offline artwork. Serve those files from the host app's own origin. No package install, build step, iframe, or CDN is required.

## 3. Mount the mascot and connect host events

Add an image and a separate text status in the host app. Load the SDK before the host's integration script:

```html
<figure class="rcmb">
  <img id="rcmb-avatar" src="/assets/mascot/rcmb-poses/01_idle.webp"
       alt="RCMB mascot" width="96" height="96">
  <figcaption id="rcmb-status" role="status" aria-live="polite">Ready</figcaption>
</figure>
<script src="/assets/rcmb-brand.js" defer></script>
<script src="/assets/rcmb-app-bridge.js" defer></script>
```

In the host-owned `rcmb-app-bridge.js`, load the local adapter and wire the hooks to **real host events**:

```js
(async () => {
  const response = await fetch("/config/rcmb-adapter.json", {
    credentials: "same-origin",
    cache: "no-store"
  });
  if (!response.ok) throw new Error("RCMB adapter could not be loaded");
  const manifest = await response.json();

  const status = document.getElementById("rcmb-status");
  const rcmb = window.RCMBBrand.createController({
    element: document.getElementById("rcmb-avatar"),
    assetBaseUrl: "/assets/mascot/",
    interactionStates: manifest.interactionStates
  });

  // These functions must be called by the host operation lifecycle, not by model text.
  window.onEcuReadStarted = (operation) => {
    rcmb.setState("processing", { operationId: operation.id });
    status.textContent = "Reading ECU…";
  };
  window.onEcuReadFinished = (result) => {
    if (result.verified === true) {
      rcmb.setState("success", { verified: true });
      status.textContent = "ECU read verified";
    } else {
      rcmb.setState("warning");
      status.textContent = "Result needs review";
    }
  };
  window.onEcuReadFailed = () => {
    rcmb.setState("error");
    status.textContent = "ECU read failed";
  };
})();
```

Replace those example callbacks with the host app's actual event system. Update visible text for warning/error/offline states; do not rely on color or pose alone. The SDK changes a static image and never initiates or verifies an operation.

### SDK hooks

- `RCMBBrand.createController({ element, assetBaseUrl, interactionStates, posePaths, onDiagnostic })` creates an isolated controller for one image.
- `controller.setState(name, evidence)` changes the pose and `data-rcmb-state`.
- `controller.configure(interactionStates)` validates and switches the state map when the host changes app profile.
- `controller.getState()` returns the last state applied.

The default asset root is `./assets/mascot/`, and `defaultPosePaths` maps the shared pose names to shipped files. Override `assetBaseUrl` for a different local asset directory, or `posePaths` when the host uses a different approved asset set. Use a non-empty `idle` state in every adapter; unsupported/disabled state names fall back to idle and are reported through `onDiagnostic` (or `console.warn`). The SDK does not add animation; if the host adds transitions, respect `prefers-reduced-motion`.

A React/Vue/Svelte app can keep the controller in a component ref and call `setState` from its existing lifecycle/event handler. The host framework still owns the component, text status, and device/API operation.

## State safety contract

- `thinking` / `explaining` describe AI interaction; they are not device-operation progress.
- `processing` is accepted only with a non-empty `operationId` from an active host operation.
- `success` is accepted only with `evidence.verified === true`, set by the host after checking its real result. A model response is not verification.
- `warning`, `error`, `offline`, and `cancelled` describe different outcomes; show the corresponding explanation in text.
- Unknown states fall back to `idle`. The Brand Core is not authorization, a safety interlock, or an ECU control layer.

The SDK checks the shape of evidence but cannot prove that the host's verification is correct. The host remains responsible for permission checks, confirmations, device APIs, result verification, and audit logging.

## Chat and API boundary

Studio's current `/api/mascot/chat` and `/api/mascot/health` are same-origin endpoints, with no general cross-origin/CORS contract. The chat server currently binds its prompt context to `motorboy-studio`; `assets/mascot.js` also expects Studio-specific DOM, IndexedDB knowledge, same-origin SSE, and Local-0.1 fallback behavior. Treat `window.MotorBoyMascot` as an internal Studio test/bridge surface, not as the cross-project SDK.

For a host app that needs chat, use its own backend and privacy/approval controls. A future shared chat service would need a separately designed contract: explicit app-adapter selection, authentication, per-origin policy, per-app rate limits, input/privacy limits, and a documented response/SSE schema. Do not enable wildcard CORS, expose provider keys in browser code, or assume CDN hosting makes the chat API reusable.

## CDN and upgrades

There is no supported public CDN or published npm package at this stage. Prefer same-origin, version-controlled static copies. Pin the SDK and Brand Core version in the host app, review changes before upgrading, and keep app adapters independent. Before any public CDN/release, decide asset-use terms and provide immutable version URLs, release checksums, CSP/SRI guidance, and a compatible update policy. The Brand Core is still draft, so shared state semantics may change before a stable release.

## MotorBoy Studio entry point

Studio already exposes RCMB through the top-level **MotorBoy Studio AI** navigation item, the home-page **คุยกับ RCMB AI** Quick Action, and the mobile **RCMB AI** tab. These all target the same `#studio-ai` section; no duplicate navigation button is needed for this integration work.
