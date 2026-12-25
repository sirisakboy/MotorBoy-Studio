-- Studio-managed, revocable backend credentials for branded integrations.
-- The raw token is never stored; only a SHA-256 verifier is persisted. RLS is
-- enabled and access is restricted to the server-side Supabase service role.

CREATE TABLE IF NOT EXISTS public.studio_api_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  token_prefix TEXT NOT NULL CHECK (token_prefix ~ '^mbst_[0-9a-f-]{36}$'),
  token_hash TEXT NOT NULL UNIQUE CHECK (char_length(token_hash) = 64 AND token_hash ~ '^[a-f0-9]{64}$'),
  scopes TEXT[] NOT NULL CHECK (cardinality(scopes) BETWEEN 1 AND 16),
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60 CHECK (rate_limit_per_minute BETWEEN 1 AND 600),
  created_by_user_id UUID NOT NULL,
  created_by_email TEXT NOT NULL CHECK (char_length(created_by_email) BETWEEN 1 AND 254),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_user_id UUID NOT NULL,
  updated_by_email TEXT NOT NULL CHECK (char_length(updated_by_email) BETWEEN 1 AND 254),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by_user_id UUID,
  revoked_by_email TEXT,
  last_used_at TIMESTAMPTZ,
  last_used_ip INET,
  CHECK (expires_at > created_at),
  CHECK ((revoked_at IS NULL AND revoked_by_user_id IS NULL AND revoked_by_email IS NULL)
      OR (revoked_at IS NOT NULL AND revoked_by_user_id IS NOT NULL AND revoked_by_email IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_studio_api_tokens_active_expiry
  ON public.studio_api_tokens (expires_at)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_studio_api_tokens_created
  ON public.studio_api_tokens (created_at DESC);

ALTER TABLE public.studio_api_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_api_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.studio_api_tokens TO service_role;
