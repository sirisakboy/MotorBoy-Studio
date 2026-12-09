-- Optional 24/7 scheduler for the allowlisted Study Library.
-- Run after 0004_study_knowledge.sql and 0003_agent_scheduler.sql.
-- Reuses the Supabase Vault secret `motorboy_agent_worker_secret`.
-- The worker endpoint still requires the same bearer token as the agent worker.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.schedule(
  'motorboy-study-worker',
  '*/15 * * * *',
  $job$
    SELECT net.http_post(
      url := 'https://motorboy-studio-console.vercel.app/api/study/worker',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          SELECT decrypted_secret
          FROM vault.decrypted_secrets
          WHERE name = 'motorboy_agent_worker_secret'
          LIMIT 1
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 280000
    )
    WHERE EXISTS (
      SELECT 1
      FROM public.study_sources
      WHERE status IN ('queued', 'ready', 'error')
        AND next_study_at <= now()
    );
  $job$
);
