-- TimSync: Penjadwalan Cron Pengingat Deadline via Supabase pg_cron (Pengganti Vercel Hobby Cron)
-- Catatan: Jangan menuliskan CRON_SECRET asli di dalam file ini atau repositori.
-- Jalankan perintah berikut secara manual di Supabase SQL Editor setelah mengganti placeholder.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- TODO: ISI MANUAL - Ganti <APP_URL> dengan URL aplikasi Anda (mis. https://timsync.domainanda.com)
-- TODO: ISI MANUAL - Ganti <CRON_SECRET> dengan nilai CRON_SECRET dari .env.local Anda
/*
SELECT cron.schedule(
  'timsync-deadline-reminders-hourly',
  '0 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://<APP_URL>/api/cron/deadline-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);
*/
