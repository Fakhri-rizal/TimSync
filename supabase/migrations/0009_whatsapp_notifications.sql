-- TimSync: Tambah kolom whatsapp_number di profiles untuk notifikasi WhatsApp per akun
-- Jalankan file ini di Supabase SQL Editor setelah 0007_notifications_and_reminders.sql

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS whatsapp_number text;

-- Pastikan format 628... (10-16 digit angka) jika diisi
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_whatsapp_format_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_whatsapp_format_check
  CHECK (
    whatsapp_number IS NULL
    OR whatsapp_number ~ '^628[0-9]{7,13}$'
  );

-- Satu nomor WhatsApp hanya boleh terhubung ke satu akun agar tidak tertimpa pengguna lain
CREATE UNIQUE INDEX IF NOT EXISTS profiles_unique_whatsapp_number
  ON public.profiles (whatsapp_number)
  WHERE whatsapp_number IS NOT NULL;

-- Pastikan kolom whatsapp_number tidak dapat dibaca oleh pengguna lain melalui Supabase client
-- (Hak SELECT pada profiles untuk authenticated tetap hanya pada kolom non-sensitif)
REVOKE SELECT ON public.profiles FROM authenticated;
GRANT SELECT (
  id,
  username,
  full_name,
  role,
  team_id,
  created_by,
  must_change_password,
  is_active,
  created_at,
  updated_at
) ON public.profiles TO authenticated;
