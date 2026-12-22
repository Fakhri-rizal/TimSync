-- TimSync Tahap 2: Skema Tugas, Penerima Tugas, RLS, GRANT, dan Storage Bukti
-- Jalankan file ini di Supabase SQL Editor setelah 0001_initial_schema.sql

-- 1. Enum Types
DO $$ BEGIN
  CREATE TYPE public.task_priority AS ENUM ('rendah', 'sedang', 'tinggi', 'mendesak');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.task_status AS ENUM ('belum_dikerjakan', 'sedang_dikerjakan', 'menunggu_review', 'selesai');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Tabel tasks & task_assignees
CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) >= 2),
  description text NOT NULL DEFAULT '',
  priority public.task_priority NOT NULL DEFAULT 'sedang',
  deadline timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.task_assignees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.task_status NOT NULL DEFAULT 'belum_dikerjakan',
  is_blocked boolean NOT NULL DEFAULT false,
  blocked_reason text,
  return_note text,
  evidence_url text,
  evidence_type text CHECK (evidence_type IN ('file', 'link') OR evidence_type IS NULL),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT task_assignees_unique UNIQUE (task_id, user_id),
  CONSTRAINT task_assignees_blocked_reason_check CHECK (
    (is_blocked = false) OR (is_blocked = true AND char_length(trim(coalesce(blocked_reason, ''))) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_tasks_team_id ON public.tasks(team_id);
CREATE INDEX IF NOT EXISTS idx_tasks_deadline ON public.tasks(deadline);
CREATE INDEX IF NOT EXISTS idx_task_assignees_user_id ON public.task_assignees(user_id);
CREATE INDEX IF NOT EXISTS idx_task_assignees_task_id ON public.task_assignees(task_id);

-- 3. Trigger updated_at
DROP TRIGGER IF EXISTS trg_tasks_updated_at ON public.tasks;
CREATE TRIGGER trg_tasks_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_task_assignees_updated_at ON public.task_assignees;
CREATE TRIGGER trg_task_assignees_updated_at
  BEFORE UPDATE ON public.task_assignees
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Aktifkan RLS
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_assignees ENABLE ROW LEVEL SECURITY;

-- 5. Policies: tasks
DROP POLICY IF EXISTS "tasks_select_policy" ON public.tasks;
CREATE POLICY "tasks_select_policy" ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'manpro' AND public.is_my_managed_team(team_id))
    OR (public.get_my_role() = 'ketua' AND team_id = public.get_my_team_id())
    OR (
      public.get_my_role() = 'anggota'
      AND team_id = public.get_my_team_id()
      AND EXISTS (
        SELECT 1 FROM public.task_assignees ta
        WHERE ta.task_id = tasks.id AND ta.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "tasks_insert_ketua" ON public.tasks;
CREATE POLICY "tasks_insert_ketua" ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_my_role() = 'ketua'
    AND team_id = public.get_my_team_id()
    AND created_by = auth.uid()
  );

DROP POLICY IF EXISTS "tasks_update_ketua" ON public.tasks;
CREATE POLICY "tasks_update_ketua" ON public.tasks
  FOR UPDATE TO authenticated
  USING (public.get_my_role() = 'ketua' AND team_id = public.get_my_team_id())
  WITH CHECK (public.get_my_role() = 'ketua' AND team_id = public.get_my_team_id());

DROP POLICY IF EXISTS "tasks_delete_ketua" ON public.tasks;
CREATE POLICY "tasks_delete_ketua" ON public.tasks
  FOR DELETE TO authenticated
  USING (public.get_my_role() = 'ketua' AND team_id = public.get_my_team_id());

-- Policies: task_assignees
DROP POLICY IF EXISTS "task_assignees_select_policy" ON public.task_assignees;
CREATE POLICY "task_assignees_select_policy" ON public.task_assignees
  FOR SELECT TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'manpro'
      AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND public.is_my_managed_team(t.team_id))
    )
    OR (
      public.get_my_role() = 'ketua'
      AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.team_id = public.get_my_team_id())
    )
    OR (public.get_my_role() = 'anggota' AND user_id = auth.uid())
  );

-- 6. GRANT & REVOKE
REVOKE ALL ON public.tasks FROM anon, public;
REVOKE ALL ON public.task_assignees FROM anon, public;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_assignees TO authenticated;

GRANT ALL ON public.tasks TO service_role;
GRANT ALL ON public.task_assignees TO service_role;

-- 7. Storage Bucket Privat untuk Bukti Tugas
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'task-evidence',
  'task-evidence',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "task_evidence_select_team" ON storage.objects;
CREATE POLICY "task_evidence_select_team" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'task-evidence'
    AND (
      public.get_my_role() = 'admin'
      OR (public.get_my_role() = 'manpro' AND public.is_my_managed_team((storage.foldername(name))[1]::uuid))
      OR (public.get_my_role() IN ('ketua', 'anggota') AND (storage.foldername(name))[1] = public.get_my_team_id()::text)
    )
  );

DROP POLICY IF EXISTS "task_evidence_insert_team" ON storage.objects;
CREATE POLICY "task_evidence_insert_team" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'task-evidence'
    AND public.get_my_role() IN ('ketua', 'anggota')
    AND (storage.foldername(name))[1] = public.get_my_team_id()::text
  );
