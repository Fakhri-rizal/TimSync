-- TimSync: Verifikasi OTP WhatsApp (masa berlaku & batas percobaan)
-- Jalankan file ini di Supabase SQL Editor setelah 0009_whatsapp_notifications.sql

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS whatsapp_verified boolean NOT NULL DEFAULT false;

-- Tabel OTP WhatsApp (hanya diakses oleh server via secret key)
CREATE TABLE IF NOT EXISTS public.whatsapp_otp_verifications (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  pending_number text NOT NULL CHECK (pending_number ~ '^628[0-9]{7,13}$'),
  otp_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_otp_verifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.whatsapp_otp_verifications FROM anon, public, authenticated;
GRANT ALL ON public.whatsapp_otp_verifications TO service_role;

-- Pastikan kolom whatsapp_number dan whatsapp_verified tetap tidak terbaca user lain via client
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
