-- MotorBoy Study Library: allowlisted, read-only web study and durable knowledge.
-- Apply after 0002_agent_runtime.sql. The browser never receives the service role.

CREATE TABLE IF NOT EXISTS public.study_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  url TEXT NOT NULL UNIQUE CHECK (char_length(url) BETWEEN 8 AND 2048),
  origin TEXT NOT NULL CHECK (char_length(origin) BETWEEN 8 AND 500),
  path TEXT NOT NULL DEFAULT '/' CHECK (char_length(path) BETWEEN 1 AND 2048),
  title TEXT NOT NULL DEFAULT '' CHECK (char_length(title) <= 300),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'studying', 'ready', 'error')),
  refresh_interval_minutes INTEGER NOT NULL DEFAULT 1440 CHECK (refresh_interval_minutes BETWEEN 60 AND 10080),
  next_study_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_id UUID,
  lease_expires_at TIMESTAMPTZ,
  last_content_hash TEXT,
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_studied_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_study_sources_due
  ON public.study_sources (status, next_study_at, updated_at)
  WHERE status IN ('queued', 'ready', 'error');

CREATE TABLE IF NOT EXISTS public.study_knowledge (
  source_id UUID PRIMARY KEY REFERENCES public.study_sources(id) ON DELETE CASCADE,
  url TEXT NOT NULL CHECK (char_length(url) BETWEEN 8 AND 2048),
  title TEXT NOT NULL DEFAULT '' CHECK (char_length(title) <= 300),
  summary TEXT NOT NULL CHECK (char_length(summary) BETWEEN 40 AND 4000),
  key_points JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(key_points) = 'array'),
  facts JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(facts) = 'array'),
  glossary JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(glossary) = 'array'),
  review_questions JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(review_questions) = 'array'),
  content_hash TEXT NOT NULL CHECK (char_length(content_hash) = 64),
  method TEXT NOT NULL CHECK (method IN ('extractive-local', 'model-synthesis')),
  model TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_knowledge_updated
  ON public.study_knowledge (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.study_runs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id UUID REFERENCES public.study_sources(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'unchanged', 'failed')),
  content_hash TEXT,
  method TEXT,
  error TEXT CHECK (error IS NULL OR char_length(error) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_runs_source
  ON public.study_runs (source_id, id DESC);

ALTER TABLE public.study_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_runs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.study_sources, public.study_knowledge, public.study_runs FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.study_runs_id_seq FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.study_sources, public.study_knowledge, public.study_runs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.study_runs_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.submit_study_source(
  p_url TEXT,
  p_origin TEXT,
  p_path TEXT,
  p_title TEXT DEFAULT '',
  p_refresh_interval_minutes INTEGER DEFAULT 1440
)
RETURNS public.study_sources
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_source public.study_sources;
BEGIN
  IF p_url IS NULL OR char_length(p_url) NOT BETWEEN 8 AND 2048 OR p_url !~* '^https://' THEN
    RAISE EXCEPTION 'invalid study URL';
  END IF;
  IF p_origin IS NULL OR char_length(p_origin) NOT BETWEEN 8 AND 500 OR p_origin !~* '^https://' THEN
    RAISE EXCEPTION 'invalid study origin';
  END IF;
  IF p_path IS NULL OR char_length(p_path) NOT BETWEEN 1 AND 2048 THEN
    RAISE EXCEPTION 'invalid study path';
  END IF;
  IF p_refresh_interval_minutes < 60 OR p_refresh_interval_minutes > 10080 THEN
    RAISE EXCEPTION 'invalid refresh interval';
  END IF;

  INSERT INTO public.study_sources (url, origin, path, title, refresh_interval_minutes, next_study_at)
  VALUES (
    p_url,
    p_origin,
    p_path,
    left(COALESCE(p_title, ''), 300),
    p_refresh_interval_minutes,
    now()
  )
  ON CONFLICT (url) DO UPDATE SET
    title = COALESCE(NULLIF(left(p_title, 300), ''), public.study_sources.title),
    refresh_interval_minutes = p_refresh_interval_minutes,
    next_study_at = LEAST(public.study_sources.next_study_at, now()),
    updated_at = now()
  RETURNING * INTO v_source;
  RETURN v_source;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_study_sources(
  p_worker_id TEXT,
  p_limit INTEGER DEFAULT 3,
  p_lease_seconds INTEGER DEFAULT 240
)
RETURNS SETOF public.study_sources
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF p_worker_id IS NULL OR char_length(p_worker_id) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'invalid study worker id';
  END IF;
  IF p_limit < 1 OR p_limit > 5 OR p_lease_seconds < 30 OR p_lease_seconds > 600 THEN
    RAISE EXCEPTION 'invalid study claim limits';
  END IF;

  UPDATE public.study_sources
  SET status = 'queued', lease_id = NULL, lease_expires_at = NULL, updated_at = now()
  WHERE status = 'studying' AND lease_expires_at <= now();

  RETURN QUERY
  WITH candidates AS (
    SELECT id
    FROM public.study_sources
    WHERE status IN ('queued', 'ready', 'error')
      AND next_study_at <= now()
    ORDER BY next_study_at, created_at
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  ), claimed AS (
    UPDATE public.study_sources AS source
    SET status = 'studying',
        lease_id = gen_random_uuid(),
        lease_expires_at = now() + make_interval(secs => p_lease_seconds),
        updated_at = now()
    FROM candidates
    WHERE source.id = candidates.id
    RETURNING source.*
  )
  SELECT * FROM claimed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_study_result(
  p_source_id UUID,
  p_lease_id UUID,
  p_knowledge JSONB
)
RETURNS public.study_knowledge
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_source public.study_sources;
  v_knowledge public.study_knowledge;
  v_summary TEXT;
  v_hash TEXT;
BEGIN
  IF p_knowledge IS NULL OR jsonb_typeof(p_knowledge) <> 'object' OR pg_column_size(p_knowledge) > 131072 THEN
    RAISE EXCEPTION 'invalid study knowledge';
  END IF;
  v_summary := p_knowledge->>'summary';
  v_hash := p_knowledge->>'contentHash';
  IF v_summary IS NULL OR char_length(v_summary) NOT BETWEEN 40 AND 4000 THEN
    RAISE EXCEPTION 'invalid study summary';
  END IF;
  IF v_hash IS NULL OR char_length(v_hash) <> 64 THEN
    RAISE EXCEPTION 'invalid study content hash';
  END IF;

  SELECT * INTO v_source FROM public.study_sources WHERE id = p_source_id FOR UPDATE;
  IF v_source.id IS NULL THEN
    RAISE EXCEPTION 'study source not found';
  END IF;
  IF p_lease_id IS NOT NULL AND v_source.lease_id IS DISTINCT FROM p_lease_id THEN
    RAISE EXCEPTION 'study source lease not held';
  END IF;

  INSERT INTO public.study_knowledge (
    source_id, url, title, summary, key_points, facts, glossary,
    review_questions, content_hash, method, model, version, created_at, updated_at
  ) VALUES (
    p_source_id,
    left(p_knowledge->'source'->>'url', 2048),
    left(COALESCE(p_knowledge->>'title', ''), 300),
    v_summary,
    COALESCE(p_knowledge->'keyPoints', '[]'::jsonb),
    COALESCE(p_knowledge->'facts', '[]'::jsonb),
    COALESCE(p_knowledge->'glossary', '[]'::jsonb),
    COALESCE(p_knowledge->'reviewQuestions', '[]'::jsonb),
    v_hash,
    CASE WHEN p_knowledge->>'method' = 'model-synthesis' THEN 'model-synthesis' ELSE 'extractive-local' END,
    left(p_knowledge->>'model', 200),
    1,
    now(),
    now()
  )
  ON CONFLICT (source_id) DO UPDATE SET
    url = EXCLUDED.url,
    title = EXCLUDED.title,
    summary = EXCLUDED.summary,
    key_points = EXCLUDED.key_points,
    facts = EXCLUDED.facts,
    glossary = EXCLUDED.glossary,
    review_questions = EXCLUDED.review_questions,
    content_hash = EXCLUDED.content_hash,
    method = EXCLUDED.method,
    model = EXCLUDED.model,
    version = public.study_knowledge.version + CASE
      WHEN public.study_knowledge.content_hash = EXCLUDED.content_hash THEN 0
      ELSE 1
    END,
    updated_at = now()
  RETURNING * INTO v_knowledge;

  UPDATE public.study_sources
  SET status = 'ready',
      title = left(COALESCE(NULLIF(p_knowledge->>'title', ''), title), 300),
      last_content_hash = v_hash,
      last_error = NULL,
      lease_id = NULL,
      lease_expires_at = NULL,
      last_studied_at = now(),
      next_study_at = now() + make_interval(mins => refresh_interval_minutes),
      updated_at = now()
  WHERE id = p_source_id;

  INSERT INTO public.study_runs (source_id, status, content_hash, method)
  VALUES (p_source_id, 'succeeded', v_hash, v_knowledge.method);

  RETURN v_knowledge;
END;
$function$;

CREATE OR REPLACE FUNCTION public.touch_study_source(
  p_source_id UUID,
  p_lease_id UUID,
  p_content_hash TEXT
)
RETURNS public.study_sources
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_source public.study_sources;
BEGIN
  SELECT * INTO v_source FROM public.study_sources WHERE id = p_source_id FOR UPDATE;
  IF v_source.id IS NULL THEN
    RAISE EXCEPTION 'study source not found';
  END IF;
  IF p_lease_id IS NOT NULL AND v_source.lease_id IS DISTINCT FROM p_lease_id THEN
    RAISE EXCEPTION 'study source lease not held';
  END IF;
  UPDATE public.study_sources
  SET status = 'ready',
      last_content_hash = left(p_content_hash, 64),
      last_error = NULL,
      lease_id = NULL,
      lease_expires_at = NULL,
      last_studied_at = now(),
      next_study_at = now() + make_interval(mins => refresh_interval_minutes),
      updated_at = now()
  WHERE id = p_source_id
  RETURNING * INTO v_source;
  INSERT INTO public.study_runs (source_id, status, content_hash, method)
  VALUES (p_source_id, 'unchanged', left(p_content_hash, 64), NULL);
  RETURN v_source;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fail_study_source(
  p_source_id UUID,
  p_lease_id UUID,
  p_error TEXT,
  p_retryable BOOLEAN DEFAULT true
)
RETURNS public.study_sources
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_source public.study_sources;
BEGIN
  SELECT * INTO v_source FROM public.study_sources WHERE id = p_source_id FOR UPDATE;
  IF v_source.id IS NULL THEN
    RAISE EXCEPTION 'study source not found';
  END IF;
  IF p_lease_id IS NOT NULL AND v_source.lease_id IS DISTINCT FROM p_lease_id THEN
    RAISE EXCEPTION 'study source lease not held';
  END IF;
  UPDATE public.study_sources
  SET status = 'error',
      last_error = left(COALESCE(p_error, 'study_failed'), 500),
      lease_id = NULL,
      lease_expires_at = NULL,
      next_study_at = now() + CASE WHEN p_retryable THEN interval '1 hour' ELSE interval '100 years' END,
      updated_at = now()
  WHERE id = p_source_id
  RETURNING * INTO v_source;
  INSERT INTO public.study_runs (source_id, status, error)
  VALUES (p_source_id, 'failed', left(COALESCE(p_error, 'study_failed'), 500));
  RETURN v_source;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_study_source(TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_study_sources(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_study_result(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.touch_study_source(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_study_source(UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.submit_study_source(TEXT, TEXT, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_study_sources(TEXT, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_study_result(UUID, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.touch_study_source(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_study_source(UUID, UUID, TEXT, BOOLEAN) TO service_role;
