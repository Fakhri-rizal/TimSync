# Panduan Deploy TimSync ke Vercel (Region Singapore)

Dokumen ini menjelaskan langkah deploy **TimSync** ke Vercel agar berjalan dekat dengan server Supabase Asia Tenggara (Singapura), daftar lengkap environment variable, serta cara mengaktifkan pengingat deadline otomatis tiap jam via `pg_cron`.

---

## 1. Pengaturan Proyek di Vercel (Region Singapore)
1. Push repositori proyek ke GitHub/GitLab/Bitbucket (pastikan `.env.local` **tidak** ikut ter-commit; sudah dicegah oleh `.gitignore`).
2. Di **Vercel Dashboard** -> **Add New Project** -> pilih repositori `TimSync`.
3. Pastikan Framework Preset: **Next.js**.
4. Buka **Project Settings** -> **Functions** -> **Function Region**, lalu pilih **Singapore (sin1)** agar latensi server Next.js ke Supabase Asia Tenggara seminimal mungkin.
5. Buka **Project Settings** -> **Environment Variables**, lalu isi variabel berikut untuk environment *Production* (dan *Preview* bila perlu):

| Variabel | Wajib | Keterangan |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Ya | Project URL dari Supabase Dashboard (`Project Settings -> API`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Ya | Publishable key dari Supabase Dashboard (`API Keys`). |
| `SUPABASE_SECRET_KEY` | Ya | Secret key dari Supabase Dashboard (`API Keys`). Hanya di server. |
| `SESSION_HMAC_SECRET` | Opsional | String acak 32+ byte untuk tanda tangan HMAC cookie `timsync_last_active` (jika kosong, memakai `SUPABASE_SECRET_KEY`). |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Ya (untuk Push) | Kunci publik VAPID (`npx web-push generate-vapid-keys`). |
| `VAPID_PRIVATE_KEY` | Ya (untuk Push) | Kunci privat VAPID. |
| `VAPID_SUBJECT` | Ya (untuk Push) | Harus diawali `mailto:` atau `https://`, mis. `mailto:admin@domainanda.com`. |
| `RESEND_API_KEY` | Opsional | API key Resend untuk pengiriman email nyata (jika kosong, disimulasikan ke log server). |
| `EMAIL_FROM` | Opsional | Pengirim email, mis. `TimSync <noreply@domainanda.com>`. |
| `CRON_SECRET` | Ya | Token acak panjang untuk mengamankan `/api/cron/deadline-reminders`. |

6. Klik **Deploy**. Setelah selesai, catat domain produksi Anda (mis. `https://timsync.vercel.app`).

---

## 2. Mengaktifkan Cron Pengingat Deadline Tiap Jam (`0008_pg_cron_deadline_reminders.sql`)
Karena paket **Vercel Hobby** membatasi Vercel Cron hanya 1 kali/hari, penjadwalan tiap jam dilakukan langsung dari PostgreSQL Supabase menggunakan `pg_cron` dan `pg_net`:

1. Buka **Supabase Dashboard** -> **SQL Editor**.
2. Jalankan perintah berikut sekali untuk mengaktifkan ekstensi:
   ```sql
   CREATE EXTENSION IF NOT EXISTS pg_cron;
   CREATE EXTENSION IF NOT EXISTS pg_net;
   ```
3. Jalankan jadwal dari template [0008_pg_cron_deadline_reminders.sql](supabase/migrations/0008_pg_cron_deadline_reminders.sql), dengan mengganti `<APP_URL>` ke domain Vercel Anda dan `<CRON_SECRET>` ke nilai `CRON_SECRET` yang sama dengan Vercel:
   ```sql
   SELECT cron.schedule(
     'timsync-deadline-reminders-hourly',
     '0 * * * *',
     $$
     SELECT net.http_post(
       url := 'https://timsync.vercel.app/api/cron/deadline-reminders',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer <CRON_SECRET>'
       ),
       body := '{}'::jsonb
     );
     $$
   );
   ```
4. Untuk memverifikasi jadwal aktif, jalankan:
   ```sql
   SELECT jobid, jobname, schedule, active FROM cron.job;
   ```
   *(Jangan pernah menuliskan nilai `CRON_SECRET` asli ke dalam file repositori.)*
