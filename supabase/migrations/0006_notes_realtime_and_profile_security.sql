-- TimSync Tahap 3: Tabel task_notes, Realtime, dan Pembatasan Kolom Sensitif profiles
-- Jalankan file ini di Supabase SQL Editor setelah 0005_perf_indexes.sql

-- 1. Tabel task_notes
CREATE TABLE IF NOT EXISTS public.task_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(trim(content)) > 0),
  is_return_note boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_notes_task_id ON public.task_notes(task_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_task_notes_team_id ON public.task_notes(team_id);

-- 2. Aktifkan RLS & GRANT untuk task_notes
ALTER TABLE public.task_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.task_notes FROM anon, public;
GRANT SELECT, INSERT ON public.task_notes TO authenticated;
GRANT ALL ON public.task_notes TO service_role;

DROP POLICY IF EXISTS "task_notes_select_policy" ON public.task_notes;
CREATE POLICY "task_notes_select_policy" ON public.task_notes
  FOR SELECT TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'manpro' AND public.is_my_managed_team(team_id))
    OR (public.get_my_role() = 'ketua' AND team_id = public.get_my_team_id())
    OR (
      public.get_my_role() = 'anggota'
      AND team_id = public.get_my_team_id()
      AND public.is_assigned_to_task(task_id)
    )
  );

DROP POLICY IF EXISTS "task_notes_insert_policy" ON public.task_notes;
CREATE POLICY "task_notes_insert_policy" ON public.task_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND (
      (public.get_my_role() = 'manpro' AND public.is_my_managed_team(team_id))
      OR (public.get_my_role() = 'ketua' AND team_id = public.get_my_team_id())
      OR (
        public.get_my_role() = 'anggota'
        AND team_id = public.get_my_team_id()
        AND public.is_assigned_to_task(task_id)
      )
    )
  );

-- 3. Pembatasan Kolom Sensitif pada profiles untuk role authenticated
-- Kolom notification_email, failed_login_attempts, locked_until tidak boleh terbaca pengguna lain.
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

-- 4. Aktifkan Supabase Realtime untuk tasks, task_assignees, dan task_notes
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'tasks'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'task_assignees'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.task_assignees;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'task_notes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.task_notes;
  END IF;
END $$;
