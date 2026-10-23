-- Cleanup is independent of a running Node worker. Leave a five-minute
-- scheduling margin inside the promised maximum of 24 hours.
create extension if not exists pg_cron with schema pg_catalog;
alter table private.capture_audio alter column expires_at set default now() + interval '23 hours 55 minutes';
update private.capture_audio set expires_at = least(expires_at, created_at + interval '23 hours 55 minutes');
create index if not exists capture_audio_expiry_idx on private.capture_audio(expires_at);
select cron.schedule('lifehint-temporary-audio-retention', '*/5 * * * *',
  'delete from private.capture_audio where expires_at <= now()');
