-- A configured deployment receives one bounded queue tick per minute.
-- Secrets are installed separately in Vault and never enter migration history.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'lifehint-cloud-worker',
  '* * * * *',
  $schedule$
    select net.http_post(
      url := endpoint.decrypted_secret || '/api/internal/worker',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'Authorization', 'Bearer ' || credential.decrypted_secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 110000
    )
    from vault.decrypted_secrets endpoint
    cross join vault.decrypted_secrets credential
    where endpoint.name = 'lifehint_worker_origin'
      and credential.name = 'lifehint_worker_secret'
  $schedule$
);
