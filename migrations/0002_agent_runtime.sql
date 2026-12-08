-- MotorBoy durable agent runtime. Apply to the dedicated Supabase project.
-- All tables are private: RLS is enabled and no anon/authenticated policies exist.
-- Only the server-side service role can call the RPCs below.

CREATE TABLE IF NOT EXISTS public.agent_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 160),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'awaiting_approval')),
  request JSONB NOT NULL CHECK (jsonb_typeof(request) = 'object'),
  requested_by TEXT NOT NULL CHECK (char_length(requested_by) BETWEEN 1 AND 120),
  tool_names TEXT[] NOT NULL DEFAULT '{}',
  requires_approval BOOLEAN NOT NULL DEFAULT false,
  approved_at TIMESTAMPTZ,
  approved_by TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_id UUID,
  lease_expires_at TIMESTAMPTZ,
  result JSONB,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agent_jobs_claim
  ON public.agent_jobs (status, available_at, created_at)
  WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS idx_agent_jobs_created
  ON public.agent_jobs (created_at DESC);

CREATE TABLE IF NOT EXISTS public.agent_job_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES public.agent_jobs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 80),
  data JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_job_events_job
  ON public.agent_job_events (job_id, id);

CREATE TABLE IF NOT EXISTS public.agent_audit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor TEXT NOT NULL CHECK (char_length(actor) BETWEEN 1 AND 160),
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 1 AND 120),
  job_id UUID REFERENCES public.agent_jobs(id) ON DELETE SET NULL,
  request_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_audit_created
  ON public.agent_audit_events (created_at DESC);

ALTER TABLE public.agent_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_job_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_audit_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.agent_jobs, public.agent_job_events, public.agent_audit_events FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_agent_job(
  p_idempotency_key TEXT,
  p_request JSONB,
  p_requested_by TEXT,
  p_tool_names TEXT[] DEFAULT '{}',
  p_requires_approval BOOLEAN DEFAULT false,
  p_max_attempts INTEGER DEFAULT 3
)
RETURNS public.agent_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_job public.agent_jobs;
BEGIN
  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 8 AND 160 THEN
    RAISE EXCEPTION 'invalid idempotency key';
  END IF;
  IF p_request IS NULL OR jsonb_typeof(p_request) <> 'object' OR pg_column_size(p_request) > 131072 THEN
    RAISE EXCEPTION 'invalid job request';
  END IF;
  IF p_tool_names IS NULL OR cardinality(p_tool_names) > 20 THEN
    RAISE EXCEPTION 'invalid tool list';
  END IF;
  IF p_max_attempts < 1 OR p_max_attempts > 10 THEN
    RAISE EXCEPTION 'invalid max attempts';
  END IF;

  INSERT INTO public.agent_jobs (
    idempotency_key, status, request, requested_by, tool_names,
    requires_approval, max_attempts
  ) VALUES (
    p_idempotency_key,
    CASE WHEN p_requires_approval THEN 'awaiting_approval' ELSE 'queued' END,
    p_request,
    left(p_requested_by, 120),
    p_tool_names,
    p_requires_approval,
    p_max_attempts
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING * INTO v_job;

  IF v_job.id IS NULL THEN
    SELECT * INTO v_job FROM public.agent_jobs WHERE idempotency_key = p_idempotency_key;
  END IF;
  RETURN v_job;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_agent_jobs(
  p_worker_id TEXT,
  p_limit INTEGER DEFAULT 1,
  p_lease_seconds INTEGER DEFAULT 240
)
RETURNS SETOF public.agent_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF p_worker_id IS NULL OR char_length(p_worker_id) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'invalid worker id';
  END IF;
  IF p_limit < 1 OR p_limit > 5 OR p_lease_seconds < 30 OR p_lease_seconds > 600 THEN
    RAISE EXCEPTION 'invalid claim limits';
  END IF;

  RETURN QUERY
  WITH expired AS (
    UPDATE public.agent_jobs
    SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
        available_at = CASE
          WHEN attempts >= max_attempts THEN available_at
          ELSE now() + make_interval(secs => LEAST(300, (power(2, attempts) * 5)::INTEGER))
        END,
        error = CASE WHEN attempts >= max_attempts THEN 'worker lease expired' ELSE error END,
        lease_id = NULL,
        lease_expires_at = NULL,
        finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END,
        updated_at = now()
    WHERE status = 'running' AND lease_expires_at <= now()
    RETURNING id
  ), candidates AS (
    SELECT id
    FROM public.agent_jobs
    WHERE status = 'queued'
      AND available_at <= now()
      AND (requires_approval = false OR approved_at IS NOT NULL)
    ORDER BY created_at
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  ), claimed AS (
    UPDATE public.agent_jobs AS job
    SET status = 'running',
        attempts = job.attempts + 1,
        lease_id = gen_random_uuid(),
        lease_expires_at = now() + make_interval(secs => p_lease_seconds),
        started_at = COALESCE(job.started_at, now()),
        updated_at = now(),
        error = NULL
    FROM candidates
    WHERE job.id = candidates.id
    RETURNING job.*
  )
  SELECT * FROM claimed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_agent_job(
  p_job_id UUID,
  p_lease_id UUID,
  p_result JSONB
)
RETURNS public.agent_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_job public.agent_jobs;
BEGIN
  IF p_result IS NULL OR jsonb_typeof(p_result) <> 'object' OR pg_column_size(p_result) > 524288 THEN
    RAISE EXCEPTION 'invalid job result';
  END IF;
  UPDATE public.agent_jobs
  SET status = 'succeeded',
      result = p_result,
      error = NULL,
      lease_id = NULL,
      lease_expires_at = NULL,
      finished_at = now(),
      updated_at = now()
  WHERE id = p_job_id AND lease_id = p_lease_id AND status = 'running'
  RETURNING * INTO v_job;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job lease not held';
  END IF;
  RETURN v_job;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fail_agent_job(
  p_job_id UUID,
  p_lease_id UUID,
  p_error TEXT,
  p_retryable BOOLEAN DEFAULT true
)
RETURNS public.agent_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_job public.agent_jobs;
BEGIN
  UPDATE public.agent_jobs
  SET status = CASE
        WHEN p_retryable AND attempts < max_attempts THEN 'queued'
        ELSE 'failed'
      END,
      available_at = CASE
        WHEN p_retryable AND attempts < max_attempts
          THEN now() + make_interval(secs => LEAST(300, (power(2, attempts) * 5)::INTEGER))
        ELSE available_at
      END,
      error = left(COALESCE(p_error, 'unknown worker failure'), 500),
      lease_id = NULL,
      lease_expires_at = NULL,
      finished_at = CASE
        WHEN p_retryable AND attempts < max_attempts THEN NULL
        ELSE now()
      END,
      updated_at = now()
  WHERE id = p_job_id AND lease_id = p_lease_id AND status = 'running'
  RETURNING * INTO v_job;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job lease not held';
  END IF;
  RETURN v_job;
END;
$function$;

CREATE OR REPLACE FUNCTION public.approve_agent_job(
  p_job_id UUID,
  p_approved_by TEXT
)
RETURNS public.agent_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_job public.agent_jobs;
BEGIN
  UPDATE public.agent_jobs
  SET status = 'queued',
      approved_at = now(),
      approved_by = left(p_approved_by, 120),
      available_at = now(),
      updated_at = now()
  WHERE id = p_job_id AND status = 'awaiting_approval' AND requires_approval = true
  RETURNING * INTO v_job;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job is not awaiting approval';
  END IF;
  RETURN v_job;
END;
$function$;

CREATE OR REPLACE FUNCTION public.append_agent_job_event(
  p_job_id UUID,
  p_kind TEXT,
  p_data JSONB DEFAULT '{}'::jsonb
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_id BIGINT;
BEGIN
  IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' OR pg_column_size(p_data) > 524288 THEN
    RAISE EXCEPTION 'invalid event data';
  END IF;
  INSERT INTO public.agent_job_events (job_id, kind, data)
  VALUES (p_job_id, left(p_kind, 80), p_data)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_agent_audit(
  p_actor TEXT,
  p_action TEXT,
  p_job_id UUID DEFAULT NULL,
  p_request_id TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_id BIGINT;
BEGIN
  IF p_metadata IS NULL OR jsonb_typeof(p_metadata) <> 'object' OR pg_column_size(p_metadata) > 32768 THEN
    RAISE EXCEPTION 'invalid audit metadata';
  END IF;
  INSERT INTO public.agent_audit_events (actor, action, job_id, request_id, metadata)
  VALUES (left(p_actor, 160), left(p_action, 120), p_job_id, left(p_request_id, 120), p_metadata)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_agent_job(TEXT, JSONB, TEXT, TEXT[], BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_agent_jobs(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_job(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_job(UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_agent_job(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.append_agent_job_event(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_agent_audit(TEXT, TEXT, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.enqueue_agent_job(TEXT, JSONB, TEXT, TEXT[], BOOLEAN, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_agent_jobs(TEXT, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_agent_job(UUID, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_agent_job(UUID, UUID, TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_agent_job(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.append_agent_job_event(UUID, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_agent_audit(TEXT, TEXT, UUID, TEXT, JSONB) TO service_role;
