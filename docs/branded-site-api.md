# Branded-site API tokens

Studio issues one revocable credential per trusted branded-site **backend**. A token is never intended for browser JavaScript. The admin screen is in the signed-in account dialog under **Branded-site API access**; server-verified Owners and Staff invited by an Owner can issue, inspect, edit, and revoke credentials. Unverified sessions cannot manage tokens.

## Before enabling

1. Apply `migrations/0011_studio_api_tokens.sql` after the existing migrations (including `0010_external_integrations.sql`) in the configured Supabase project.
2. Configure `SUPABASE_URL`, the Supabase public/anon key, and `SUPABASE_SERVICE_ROLE_KEY` in the Studio server environment. The service-role key stays server-side.
3. Configure invite-only Studio auth and the server-managed `MOTORBOY_OWNER_EMAILS` Owner allowlist.
4. Sign in as a server-verified Owner or Staff member invited by an Owner, then issue a different token for each branded-site backend. Tokens expire after a selected 30, 90, 180, or 365 days and are limited to 1–600 requests per minute.
5. Copy the secret once into that site's backend secret manager. Studio persists only its SHA-256 verifier. The list shows a non-secret token prefix, scopes, expiry, rate limit, and last-use metadata. Scope edits apply on the next request; revocation is checked on every request.

Token storage and authorization require the token table from migration `0011` and the distributed rate-limit function from migration `0010`; if either is unavailable or the server-side service role is missing, the gateway fails closed. API usage audit writes use the existing `0010` audit function on a best-effort basis and never include prompts or record contents.

## Studio access setup

Studio account access uses invite-only Supabase Email Auth with PKCE. Disable public sign-up and allow the exact callback URL `${MOTORBOY_SITE_URL}/auth/supabase/callback` (the default site URL is `https://motorboy-studio-console.vercel.app`). Configure email delivery before relying on sign-in links. The first Owner identity must be in the server-only `MOTORBOY_OWNER_EMAILS` allowlist; only that server-verified Owner can invite Staff. The server reads roles from the verified Auth response and trusted `app_metadata`, never from a browser-selected role. Keep `SUPABASE_SERVICE_ROLE_KEY` on the server.

## Server-to-server gateway

Base URL: `https://motorboy-studio-console.vercel.app/api/v1`

Send `Authorization: Bearer <token>` and `Accept: application/json`. Add `Content-Type: application/json` for POST requests. The gateway rejects requests carrying an `Origin` header as an additional browser-use safeguard; it does not enable CORS.

Each operation is separately grantable per token:

| Scope | Method and path | Effect |
| --- | --- | --- |
| `ai.chat` | `POST /ai/chat` | Existing Mascot chat endpoint; uses the server-side model configuration and returns its streaming response. Request body follows `/api/mascot/chat` (`message`, optional `history`, `images`, and supported context fields). |
| `ai.creative` | `POST /ai/creative` | Existing Gemini creative-copy endpoint (`prompt`, optional `aspectRatio`, `theme`). Does not grant other Gemini routes, code execution, agent jobs, or worker access. |
| `study.knowledge.read` | `GET /study/knowledge?q=...&limit=...` | Search the central Study knowledge library. `q` and `limit` are the only accepted query parameters. |
| `study.status.read` | `GET /study/status` | Read the active Study allowlist, declared capabilities, AI/provider readiness, storage reachability, and library counts. This does not grant worker access. |
| `study.sources.read` | `GET /study/sources` | List central Study sources. |
| `study.sources.submit` | `POST /study/sources` | Submit or refresh a source record using the existing Study URL allowlist. There is no delete endpoint. |
| `study.run` | `POST /study/run` | Read an allowlisted URL, use the configured Study model provider, and may create/update shared source and knowledge records. This can consume model quota and is deliberately a separate scope. |

A server-verified Owner or invited Staff member chooses individual scopes at issuance and may change them later. No scope is selected automatically. Requests with a valid token but a missing scope receive `403 scope_required`; unknown methods/paths are not forwarded.

### Shared Study data warning

Study sources and knowledge are shared central Studio data; the active Study API does not provide tenant/project isolation per branded site. Granting any `study.*` scope therefore permits access to shared Study data within that operation. This feature does **not** expose local browser IndexedDB (`Shop AI Database`), arbitrary SQL, the `integration_resources` table, diagnostic scans, private files, service-role credentials, Dropbox, agent/operator APIs, worker/cron credentials, or any API scope that is not listed above.

## Example

Store the token in the branded backend's secret manager, for example as `MOTORBOY_STUDIO_API_TOKEN`. Do not use a `VITE_`, `NEXT_PUBLIC_`, or other client-exposed variable. A server-side call can look like:

```js
const response = await fetch("https://motorboy-studio-console.vercel.app/api/v1/study/knowledge?q=brake&limit=5", {
  headers: {
    Authorization: `Bearer ${process.env.MOTORBOY_STUDIO_API_TOKEN}`,
    Accept: "application/json"
  }
});
```

Never log or return the Authorization header, never pass the token through a browser, and never commit it to source control. Rotate by issuing a replacement token and then revoking the old one.

The pre-existing `/api/mascot/chat`, `/api/gemini/creative`, and `/api/study/*` app routes remain unchanged for Studio itself. Branded integrations should use the scoped `/api/v1` paths; scopes apply only to that gateway.
