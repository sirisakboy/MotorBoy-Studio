# MotorBoy Shop integration contract

## Deployment boundary

MotorBoy Shop currently runs its API on Cloudflare Pages Functions. Keep the Studio API key inside a Cloudflare secret binding and call Studio only from a server-side Function:

```text
Browser / Android WebView
  -> MotorBoy Shop Cloudflare Pages Function
      -> AI model (Gemini or OpenAI Realtime server-side tool handler)
      -> MotorBoy Studio API (server-to-server Bearer)
          -> PostgreSQL mechanic knowledge
```

Never place the Studio key in React/Vite variables, browser storage, HTML, client requests, or the Android APK.

## Cloudflare secrets

Configure these in the Cloudflare Pages project as encrypted secrets, not in `wrangler.toml` or `.dev.vars.example`:

- `MOTORBOY_STUDIO_API_URL`: base URL of the deployed Studio API.
- `MOTORBOY_STUDIO_TOOL_API_KEY`: must match `MOTORBOY_TOOL_API_KEY` in Vercel.

The human review key `MOTORBOY_KNOWLEDGE_REVIEW_KEY` must never be copied to Cloudflare Shop runtime.

## Server-side call sequence

1. The Shop Function requests `GET {MOTORBOY_STUDIO_API_URL}/api/v1/tools` with `Authorization: Bearer ...`.
2. It provides the returned function schemas to the model using the model provider's expected tool format.
3. It receives a model function-call event, validates the tool name against the fetched allowlist, parses the arguments as JSON, and calls `POST /api/v1/tools/execute`.
4. The execution request body is `{ "tool_name": "search_mechanic_knowledge", "arguments": { "query": "Wave 125", "limit": 5 } }`.
5. The Shop Function returns the tool result to the model as a function/tool result, then streams the final response to the browser.

Use a short timeout, cap request and response sizes, and never log authorization headers or customer query contents. Handle 401/403 as configuration failures; handle 429 with backoff; do not retry draft creation automatically unless an idempotency key is added.

## Provider-specific integration note

The current MotorBoy Shop `functions/api/chat.ts` uses Gemini `streamGenerateContent` and assembles a request with `systemInstruction`, `contents`, and `generationConfig`. The inspected implementation does not currently declare Gemini `functionDeclarations` or process `functionCall` / `functionResponse` parts.

Therefore, the Studio API foundation is ready for server-side tool calls, but the Shop AI runtime still needs a separate provider adapter before the tools become available in live chat or voice. Do not claim live integration until that adapter is implemented, tested, and deployed.

## Rollout order

1. Deploy the Studio API with PostgreSQL and the two separate secrets.
2. Verify health, tool discovery, draft creation, review queue, publish/reject, and published search in staging.
3. Add the Cloudflare secrets to a non-production Shop environment.
4. Implement and test the provider-specific tool-call adapter in a separate Shop branch.
5. Verify the API key never appears in built assets, browser network requests, Android APK resources, or logs.
6. Promote only after end-to-end tests pass.
