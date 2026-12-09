-- Scheduled Git -> Supabase catalog sync.
-- The Edge Function holds no database credentials in source; Supabase injects
-- them at runtime. This private config row holds the project URL, anon JWT
-- (gateway only) and the sync token. Insert it once per project:
--
--   INSERT INTO public.studio_sync_config (id, function_url, anon_key, sync_token)
--   VALUES (true, 'https://PROJECT.supabase.co/functions/v1/studio-catalog-sync',
--           'ANON_JWT', 'STUDIO_SYNC_TOKEN')
--   ON CONFLICT (id) DO UPDATE SET
--     function_url = EXCLUDED.function_url,
--     anon_key = EXCLUDED.anon_key,
--     sync_token = EXCLUDED.sync_token,
--     updated_at = now();

CREATE TABLE IF NOT EXISTS public.studio_sync_config (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
  function_url TEXT NOT NULL CHECK (function_url LIKE 'https://%/functions/v1/studio-catalog-sync'),
  anon_key TEXT NOT NULL CHECK (char_length(anon_key) BETWEEN 40 AND 4000),
  sync_token TEXT NOT NULL CHECK (char_length(sync_token) BETWEEN 32 AND 200),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.studio_sync_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_sync_config FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.studio_sync_config TO service_role;

CREATE OR REPLACE FUNCTION public.invoke_studio_catalog_sync()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  config public.studio_sync_config%ROWTYPE;
  request_id BIGINT;
BEGIN
  SELECT * INTO config FROM public.studio_sync_config WHERE id = true;
  IF config.function_url IS NULL THEN
    RAISE EXCEPTION 'studio_sync_config_missing';
  END IF;
  SELECT net.http_post(
    url := config.function_url,
    body := jsonb_build_object(
      'token', config.sync_token,
      'action', 'sync',
      'dryRun', false
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || config.anon_key
    ),
    timeout_milliseconds := 300000
  ) INTO request_id;
  RETURN request_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.invoke_studio_catalog_sync() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_studio_catalog_sync() TO service_role;

DO $schedule$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'studio-catalog-sync') THEN
    PERFORM cron.unschedule('studio-catalog-sync');
  END IF;
  PERFORM cron.schedule(
    'studio-catalog-sync',
    '45 1 * * *',
    'select public.invoke_studio_catalog_sync()'
  );
END;
$schedule$;