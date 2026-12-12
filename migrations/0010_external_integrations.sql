-- Versioned external integration API: tenant-scoped records, append-only audit,
-- and distributed per-credential rate limits. All access goes through the
-- server-side Supabase service role; anon/authenticated clients get no grants.

CREATE TABLE IF NOT EXISTS public.integration_resources (
  project_id TEXT NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 100 AND project_id ~ '^[A-Za-z0-9._-]+$'),
  resource TEXT NOT NULL CHECK (resource IN (
    'shopKnowledge', 'studyNotes', 'studySources', 'workbenchProgress',
    'commerceItems', 'creativeAssets', 'agentEvals', 'files'
  )),
  record_id TEXT NOT NULL CHECK (char_length(record_id) BETWEEN 1 AND 128 AND record_id ~ '^[A-Za-z0-9_-]+$'),
  owner_uid TEXT CHECK (owner_uid IS NULL OR (char_length(owner_uid) BETWEEN 1 AND 128 AND owner_uid ~ '^[A-Za-z0-9_-]+$')),
  data JSONB NOT NULL CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) <= 524288),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, resource, record_id)
);

CREATE INDEX IF NOT EXISTS idx_integration_resources_project_resource_updated
  ON public.integration_resources (project_id, resource, updated_at DESC, record_id);

CREATE TABLE IF NOT EXISTS public.integration_api_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL UNIQUE,
  project_id TEXT CHECK (project_id IS NULL OR char_length(project_id) <= 100),
  principal_id TEXT NOT NULL CHECK (char_length(principal_id) BETWEEN 1 AND 160),
  auth_type TEXT NOT NULL CHECK (auth_type IN ('api-key', 'firebase-owner', 'unknown')),
  operation TEXT NOT NULL CHECK (char_length(operation) BETWEEN 1 AND 120),
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
  resource TEXT NOT NULL CHECK (char_length(resource) BETWEEN 1 AND 180),
  record_id TEXT CHECK (record_id IS NULL OR char_length(record_id) <= 128),
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'denied', 'conflict')),
  status INTEGER NOT NULL CHECK (status BETWEEN 100 AND 599),
  ip TEXT CHECK (ip IS NULL OR char_length(ip) <= 64),
  details JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object' AND pg_column_size(details) <= 16384),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_integration_api_audit_created
  ON public.integration_api_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_integration_api_audit_project_created
  ON public.integration_api_audit (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.integration_api_rate_limits (
  key_hash TEXT PRIMARY KEY CHECK (char_length(key_hash) = 64 AND key_hash ~ '^[a-f0-9]+$'),
  window_started_at TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_integration_api_rate_limits_updated
  ON public.integration_api_rate_limits (updated_at);

ALTER TABLE public.integration_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_api_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_api_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.integration_resources, public.integration_api_audit, public.integration_api_rate_limits
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.integration_resources TO service_role;
GRANT INSERT, UPDATE, DELETE ON public.integration_resources TO service_role;
GRANT SELECT, INSERT ON public.integration_api_audit TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.integration_api_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.integration_log_api_event(p_event JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_request_id UUID;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_event IS NULL OR jsonb_typeof(p_event) <> 'object' OR pg_column_size(p_event) > 16384 THEN
    RAISE EXCEPTION 'invalid integration audit event' USING ERRCODE = '22023';
  END IF;

  v_request_id := (p_event->>'request_id')::UUID;
  INSERT INTO public.integration_api_audit (
    request_id, project_id, principal_id, auth_type, operation,
    action, resource, record_id, outcome, status, ip, details
  ) VALUES (
    v_request_id,
    nullif(left(p_event->>'project_id', 100), ''),
    left(coalesce(nullif(p_event->>'principal_id', ''), 'unknown'), 160),
    CASE WHEN p_event->>'auth_type' IN ('api-key', 'firebase-owner') THEN p_event->>'auth_type' ELSE 'unknown' END,
    left(coalesce(nullif(p_event->>'operation', ''), 'unknown'), 120),
    left(coalesce(nullif(p_event->>'action', ''), 'unknown'), 80),
    left(coalesce(nullif(p_event->>'resource', ''), '-'), 180),
    nullif(left(p_event->>'record_id', 128), ''),
    CASE WHEN p_event->>'outcome' IN ('success', 'conflict') THEN p_event->>'outcome' ELSE 'denied' END,
    greatest(100, least(599, coalesce((p_event->>'status')::INTEGER, 500))),
    nullif(left(p_event->>'ip', 64), ''),
    CASE WHEN jsonb_typeof(p_event->'details') = 'object' THEN p_event->'details' ELSE '{}'::jsonb END
  ) ON CONFLICT (request_id) DO NOTHING;
  RETURN TRUE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.integration_write_resource(
  p_project_id TEXT,
  p_owner_uid TEXT,
  p_resource TEXT,
  p_record_id TEXT,
  p_data JSONB,
  p_expected_revision INTEGER,
  p_mode TEXT,
  p_audit JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_current public.integration_resources;
  v_exists BOOLEAN;
  v_result public.integration_resources;
  v_outcome TEXT;
  v_status INTEGER;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_project_id IS NULL OR p_project_id !~ '^[A-Za-z0-9._-]{1,100}$'
    OR p_resource IS NULL OR p_resource NOT IN ('shopKnowledge', 'studyNotes', 'studySources', 'workbenchProgress', 'commerceItems', 'creativeAssets', 'agentEvals', 'files')
    OR p_record_id IS NULL OR p_record_id !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_mode IS NULL OR p_mode NOT IN ('create', 'update', 'delete')
    OR p_audit IS NULL OR jsonb_typeof(p_audit) <> 'object' THEN
    RAISE EXCEPTION 'invalid integration write' USING ERRCODE = '22023';
  END IF;
  IF p_mode <> 'delete' AND (p_data IS NULL OR jsonb_typeof(p_data) <> 'object' OR pg_column_size(p_data) > 524288) THEN
    RAISE EXCEPTION 'invalid integration resource data' USING ERRCODE = '22023';
  END IF;

  IF p_mode = 'create' THEN
    INSERT INTO public.integration_resources (project_id, owner_uid, resource, record_id, data)
    VALUES (p_project_id, p_owner_uid, p_resource, p_record_id, p_data)
    ON CONFLICT (project_id, resource, record_id) DO NOTHING
    RETURNING * INTO v_result;
    v_exists := FOUND;
    IF v_exists THEN
      v_outcome := 'success'; v_status := 201;
    ELSE
      SELECT * INTO v_current
        FROM public.integration_resources
        WHERE project_id = p_project_id AND resource = p_resource AND record_id = p_record_id;
      v_exists := FOUND;
      v_outcome := 'conflict'; v_status := 409;
    END IF;
  ELSE
    SELECT * INTO v_current
      FROM public.integration_resources
      WHERE project_id = p_project_id AND resource = p_resource AND record_id = p_record_id
      FOR UPDATE;
    v_exists := FOUND;

    IF NOT v_exists THEN
      v_outcome := 'denied'; v_status := 404;
    ELSIF p_expected_revision IS NULL OR p_expected_revision <> v_current.revision THEN
      v_outcome := 'conflict'; v_status := 409;
    ELSIF p_mode = 'delete' THEN
      DELETE FROM public.integration_resources
        WHERE project_id = p_project_id AND resource = p_resource AND record_id = p_record_id;
      v_outcome := 'success'; v_status := 200;
    ELSE
      UPDATE public.integration_resources
        SET owner_uid = coalesce(p_owner_uid, v_current.owner_uid),
            data = p_data,
            revision = v_current.revision + 1,
            updated_at = now()
        WHERE project_id = p_project_id AND resource = p_resource AND record_id = p_record_id
        RETURNING * INTO v_result;
      v_outcome := 'success'; v_status := 200;
    END IF;
  END IF;

  PERFORM public.integration_log_api_event(
    p_audit || jsonb_build_object('outcome', v_outcome, 'status', v_status)
  );

  IF v_outcome = 'success' AND p_mode <> 'delete' THEN
    RETURN jsonb_build_object(
      'outcome', v_outcome,
      'record', jsonb_build_object(
        'projectId', v_result.project_id,
        'ownerUid', v_result.owner_uid,
        'resource', v_result.resource,
        'id', v_result.record_id,
        'data', v_result.data,
        'revision', v_result.revision,
        'createdAt', v_result.created_at,
        'updatedAt', v_result.updated_at
      )
    );
  END IF;
  IF v_outcome = 'conflict' AND v_exists THEN
    RETURN jsonb_build_object('outcome', v_outcome, 'currentRevision', v_current.revision);
  END IF;
  RETURN jsonb_build_object('outcome', v_outcome);
END;
$function$;

CREATE OR REPLACE FUNCTION public.integration_consume_api_rate_limit(
  p_key_hash TEXT,
  p_limit INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row public.integration_api_rate_limits;
  v_reset_at TIMESTAMPTZ;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_key_hash IS NULL OR p_key_hash !~ '^[a-f0-9]{64}$'
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 600 THEN
    RAISE EXCEPTION 'invalid rate limit arguments' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.integration_api_rate_limits AS current_limit (key_hash, window_started_at, request_count, updated_at)
  VALUES (p_key_hash, now(), 1, now())
  ON CONFLICT (key_hash) DO UPDATE SET
    window_started_at = CASE
      WHEN current_limit.window_started_at <= now() - interval '60 seconds' THEN now()
      ELSE current_limit.window_started_at
    END,
    request_count = CASE
      WHEN current_limit.window_started_at <= now() - interval '60 seconds' THEN 1
      ELSE current_limit.request_count + 1
    END,
    updated_at = now()
  RETURNING * INTO v_row;

  v_reset_at := v_row.window_started_at + interval '60 seconds';
  IF random() < 0.005 THEN
    WITH expired AS (
      SELECT key_hash FROM public.integration_api_rate_limits
      WHERE updated_at < now() - interval '1 day'
      ORDER BY updated_at
      LIMIT 100
    )
    DELETE FROM public.integration_api_rate_limits AS limits
      USING expired WHERE limits.key_hash = expired.key_hash;
  END IF;

  RETURN jsonb_build_object(
    'allowed', v_row.request_count <= p_limit,
    'limit', p_limit,
    'remaining', greatest(0, p_limit - v_row.request_count),
    'retryAfter', greatest(1, ceil(extract(epoch FROM (v_reset_at - now())))::INTEGER),
    'resetAt', v_reset_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.integration_log_api_event(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.integration_write_resource(TEXT, TEXT, TEXT, TEXT, JSONB, INTEGER, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.integration_consume_api_rate_limit(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.integration_log_api_event(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.integration_write_resource(TEXT, TEXT, TEXT, TEXT, JSONB, INTEGER, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.integration_consume_api_rate_limit(TEXT, INTEGER) TO service_role;
