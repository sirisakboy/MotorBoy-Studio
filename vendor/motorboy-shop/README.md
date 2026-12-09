# Vendored MotorBoy Shop AI mascot backend

Source of truth: `sirisakboy/motorboy-shop` at `be3a6c0e215b6242619cc39c641585433c2cdfab`.

This directory contains the subset of the upstream TypeScript backend needed by the mascot chat:
Cloudflare Pages Function transport, AI cascade, department router, offline Isan model,
parts/shop knowledge grounding, public-AI fallback, and shared request helpers.

Build outputs:

- `core/mascot/chat-backend.cjs` — bundled Node backend used by `api/mascot/chat.js`
- `assets/mascot-offline.js` — browser copy of the zero-import offline Isan responder

Rebuild after updating the vendored source:

```bash
npm run build:mascot
```

The build is intentionally pinned to the recorded upstream commit. Review upstream changes before
rebasing. Do not put API keys in this directory or in browser assets.
