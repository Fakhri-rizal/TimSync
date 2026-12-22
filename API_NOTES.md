# Catatan Konfigurasi API & Environment (`API_NOTES.md`)

Dokumen ini menjelaskan seluruh variabel environment yang dibutuhkan oleh **TimSync**, cara mendapatkannya, dan file mana saja yang menggunakannya.

> **Penting:** Jangan pernah menuliskan kunci rahasia langsung di dalam kode sumber atau mengunggah `.env.local` ke repositori Git.

---

## Daftar Variabel Environment

| Variabel | Sifat | Fungsi | Cara Mendapatkan | File yang Memakai |
| :--- | :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Publik | URL proyek Supabase Anda. | Supabase Dashboard -> **Project Settings** -> **API** -> *Project URL*. | `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts`, `src/lib/supabase/middleware.ts`, `scripts/seed-admin.ts` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publik | Publishable key untuk akses klien & SSR dengan RLS. | Supabase Dashboard -> **Project Settings** -> **API Keys** -> *Publishable key*. | `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/middleware.ts` |
| `SUPABASE_SECRET_KEY` | **Rahasia (Server Only)** | Secret key untuk Admin API (buat/reset user, putus sesi, tulis audit log, cron). | Supabase Dashboard -> **Project Settings** -> **API Keys** -> *Secret key*. | `src/lib/supabase/admin.ts`, `scripts/seed-admin.ts` |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Publik | Kunci publik VAPID untuk mendaftarkan Web Push di browser. | Jalankan `npx web-push generate-vapid-keys` di terminal. | `src/components/PushNotificationSetup.tsx` (Tahap 4) |
| `VAPID_PRIVATE_KEY` | **Rahasia (Server Only)** | Kunci privat VAPID untuk mengirim Web Push dari server. | Hasil pasangan dari perintah `npx web-push generate-vapid-keys`. | `src/lib/notifications/push.ts` (Tahap 4) |
| `VAPID_SUBJECT` | Konfigurasi | Identitas pengirim VAPID (format `mailto:email@domain.com` atau URL situs). | Isi dengan alamat email admin atau URL aplikasi Anda. | `src/lib/notifications/push.ts` (Tahap 4) |
| `RESEND_API_KEY` | **Rahasia (Server Only)** | API key layanan email Resend untuk mengirim notifikasi email. | Daftar di [resend.com](https://resend.com) -> **API Keys** -> **Create API Key**. | `src/lib/notifications/email.ts` (Tahap 4) |
| `EMAIL_FROM` | Konfigurasi | Alamat pengirim email notifikasi (contoh: `TimSync <noreply@domainanda.com>`). | Verifikasi domain di Resend atau gunakan alamat pengirim uji coba Resend. | `src/lib/notifications/email.ts` (Tahap 4) |
| `WHATSAPP_CLOUD_TOKEN` | **Rahasia (Server Only)** | Token akses WhatsApp Cloud API (Meta). | Meta for Developers -> WhatsApp -> **API Setup**. | `src/lib/notifications/whatsapp.ts` |
| `WHATSAPP_PHONE_NUMBER_ID` | Konfigurasi | Phone Number ID WhatsApp Cloud API (Meta). | Meta for Developers -> WhatsApp -> **API Setup**. | `src/lib/notifications/whatsapp.ts` |
| `WHATSAPP_TEMPLATE_NAME` | Konfigurasi | Nama Message Template Meta untuk notifikasi tugas (default: `timsync_notification`, 2 parameter body). | Meta Business Manager -> WhatsApp Manager -> **Message Templates**. | `src/lib/notifications/whatsapp.ts` |
| `WHATSAPP_OTP_TEMPLATE_NAME` | Konfigurasi | Nama Message Template Meta untuk OTP verifikasi (default: `timsync_otp`, 1 parameter body). | Meta Business Manager -> WhatsApp Manager -> **Message Templates**. | `src/lib/notifications/whatsapp.ts` |
| `WHATSAPP_TEMPLATE_LANG` | Konfigurasi | Kode bahasa template WhatsApp Meta (default: `id`). | Sesuaikan dengan bahasa template yang disetujui di Meta. | `src/lib/notifications/whatsapp.ts` |
| `WHATSAPP_GATEWAY_URL` | Konfigurasi | URL endpoint HTTP Gateway WhatsApp (mis. Fonnte/Wablas) jika tidak memakai Cloud API Meta. | Dashboard penyedia Gateway WhatsApp Anda. | `src/lib/notifications/whatsapp.ts` |
| `WHATSAPP_GATEWAY_TOKEN` | **Rahasia (Server Only)** | API token untuk Gateway HTTP WhatsApp. | Dashboard penyedia Gateway WhatsApp Anda. | `src/lib/notifications/whatsapp.ts` |
| `CRON_SECRET` | **Rahasia (Server Only)** | Token otorisasi untuk mengamankan endpoint cron `/api/cron/deadline-reminders`. | Buat string acak panjang (mis. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). | `src/app/api/cron/deadline-reminders/route.ts` (Tahap 4) |

---

## Perilaku Fallback Saat Kunci Belum Diisi
- Jika `NEXT_PUBLIC_VAPID_PUBLIC_KEY` atau `VAPID_PRIVATE_KEY` belum diisi, fitur Web Push akan melewati pengiriman push nyata dan menulis simulasi pengiriman ke log server (`[SIMULASI WEB PUSH]`).
- Jika `RESEND_API_KEY` belum diisi, pengiriman email akan menulis simulasi isi email ke log server (`[SIMULASI EMAIL]`) agar aplikasi tetap berjalan normal selama pengembangan.

---

## Penjadwalan Cron Pengingat Deadline (Tiap Jam, Zona Waktu Asia/Jakarta)
Karena paket **Vercel Hobby** hanya mengizinkan cron 1 kali per hari, penjadwalan tiap jam (`0 * * * *`) menggunakan **Supabase `pg_cron` + `pg_net`** (lihat template di `supabase/migrations/0008_pg_cron_deadline_reminders.sql`) atau scheduler eksternal (seperti GitHub Actions `schedule` atau cron-job.org) yang memanggil:
- `POST https://<APP_URL>/api/cron/deadline-reminders`
- Header: `Authorization: Bearer <CRON_SECRET>`
