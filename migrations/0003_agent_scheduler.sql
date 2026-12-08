-- Optional durable scheduler for the MotorBoy agent queue.
-- Run after 0002_agent_runtime.sql and replace the placeholder secret before use.
-- The live project uses Supabase Vault so the scheduler command does not contain
-- the worker bearer token in plain text.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Run once with a real value from the deployment secret manager:
-- SELECT vault.create_secret(
--   'REPLACE_WITH_MOTORBOY_AGENT_WORKER_SECRET',
--   'motorboy_agent_worker_secret',
--   'Bearer token for MotorBoy durable agent worker'
-- );

SELECT cron.schedule(
  'motorboy-agent-worker',
  '* * * * *',
  $job$
    SELECT net.http_post(
      url := 'https://motorboy-studio-console.vercel.app/api/agent/worker',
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
      FROM public.agent_jobs
      WHERE status = 'queued'
        AND available_at <= now()
        AND (requires_approval = false OR approved_at IS NOT NULL)
    );
  $job$
);
