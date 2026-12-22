-- TimSync Tahap 1: Skema Database (teams, profiles, audit_logs), RLS, Policy, dan GRANT
-- Jalankan file ini di Supabase SQL Editor atau via Supabase CLI

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Enum Types
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('admin', 'manpro', 'ketua', 'anggota');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Tabel Tahap 1
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) >= 4),
  created_by uuid NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL CHECK (char_length(trim(username)) >= 3),
  full_name text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  role public.user_role NOT NULL,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notification_email text,
  must_change_password boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  failed_login_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_role_team_check CHECK (
    (role IN ('admin', 'manpro') AND team_id IS NULL) OR
    (role IN ('ketua', 'anggota') AND team_id IS NOT NULL)
  )
);

ALTER TABLE public.teams
  DROP CONSTRAINT IF EXISTS teams_created_by_fkey;
ALTER TABLE public.teams
  ADD CONSTRAINT teams_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE RESTRICT;

-- Username unik per tim (untuk ketua & anggota), dan unik global untuk admin & manpro
CREATE UNIQUE INDEX IF NOT EXISTS profiles_unique_username_in_team
  ON public.profiles (team_id, lower(username))
  WHERE team_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_unique_username_global
  ON public.profiles (lower(username))
  WHERE team_id IS NULL;

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_username text NOT NULL,
  actor_role text NOT NULL,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  team_name text,
  action text NOT NULL,
  target_type text,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_team_id ON public.profiles(team_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_team_id ON public.audit_logs(team_id);

-- 3. Trigger updated_at otomatis
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_teams_updated_at ON public.teams;
CREATE TRIGGER trg_teams_updated_at
  BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Trigger Append-Only untuk audit_logs (melarang UPDATE & DELETE)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs bersifat append-only dan tidak boleh diubah atau dihapus';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_no_update ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_no_update
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 5. Helper Functions untuk RLS (SECURITY DEFINER agar bebas rekursi)
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.get_my_team_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT team_id FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.is_my_managed_team(target_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.teams
    WHERE id = target_team_id AND created_by = auth.uid()
  );
$$;

-- 6. Aktifkan Row Level Security (RLS) di semua tabel
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 7. Policies
-- teams
DROP POLICY IF EXISTS "teams_select_policy" ON public.teams;
CREATE POLICY "teams_select_policy" ON public.teams
  FOR SELECT TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'manpro' AND created_by = auth.uid())
    OR (public.get_my_role() IN ('ketua', 'anggota') AND id = public.get_my_team_id())
  );

DROP POLICY IF EXISTS "teams_insert_manpro" ON public.teams;
CREATE POLICY "teams_insert_manpro" ON public.teams
  FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() = 'manpro' AND created_by = auth.uid());

DROP POLICY IF EXISTS "teams_update_manpro" ON public.teams;
CREATE POLICY "teams_update_manpro" ON public.teams
  FOR UPDATE TO authenticated
  USING (public.get_my_role() = 'manpro' AND created_by = auth.uid())
  WITH CHECK (public.get_my_role() = 'manpro' AND created_by = auth.uid());

-- profiles
DROP POLICY IF EXISTS "profiles_select_policy" ON public.profiles;
CREATE POLICY "profiles_select_policy" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'manpro' AND role IN ('ketua', 'anggota') AND public.is_my_managed_team(team_id))
    OR (public.get_my_role() IN ('ketua', 'anggota') AND team_id = public.get_my_team_id())
  );

-- audit_logs (hanya admin yang boleh membaca; insert via secret key di server)
DROP POLICY IF EXISTS "audit_logs_select_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.get_my_role() = 'admin');

-- 8. GRANT & REVOKE Eksplisit
REVOKE ALL ON public.teams FROM anon, public;
REVOKE ALL ON public.profiles FROM anon, public;
REVOKE ALL ON public.audit_logs FROM anon, public;

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE ON public.teams TO authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

GRANT ALL ON public.teams TO service_role;
GRANT ALL ON public.profiles TO service_role;
GRANT ALL ON public.audit_logs TO service_role;

GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_team_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_my_managed_team(uuid) TO authenticated;
