-- OPTIONAL, run only once email sending exists (needs a sending domain + Resend, see backend/README.md).
-- Runs hourly on Mondays (UTC); the send-weekly-pdf function only acts during Monday 08:00-08:59 Pacific,
-- so daylight-saving changes need no edits, and a second run in the same window sends nothing twice.
-- Prerequisites: enable the pg_cron and pg_net extensions, and store the shared secret in Vault:
--   select vault.create_secret('<random string, same as the CRON_SECRET function secret>', 'owo_cron_secret');
--   select vault.create_secret('https://<OWO project ref>.supabase.co', 'owo_project_url');
select cron.schedule(
  'owo-weekly-guide-email',
  '0 * * * 1',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'owo_project_url') || '/functions/v1/send-weekly-pdf',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'owo_cron_secret')),
    body := '{}'::jsonb
  );
  $$
);
-- To pause:  select cron.unschedule('owo-weekly-guide-email');
