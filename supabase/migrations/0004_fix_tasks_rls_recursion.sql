-- TimSync: Perbaikan mutual recursion RLS antara tasks dan task_assignees
-- Jalankan file ini di Supabase SQL Editor setelah 0003_fix_audit_logs_fk_trigger.sql

CREATE OR REPLACE FUNCTION public.is_assigned_to_task(target_task_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.task_assignees
    WHERE task_id = target_task_id AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.get_task_team_id(target_task_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT team_id FROM public.tasks WHERE id = target_task_id;
$$;

GRANT EXECUTE ON FUNCTION public.is_assigned_to_task(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_task_team_id(uuid) TO authenticated;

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
      AND public.is_assigned_to_task(tasks.id)
    )
  );

DROP POLICY IF EXISTS "task_assignees_select_policy" ON public.task_assignees;
CREATE POLICY "task_assignees_select_policy" ON public.task_assignees
  FOR SELECT TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'manpro'
      AND public.is_my_managed_team(public.get_task_team_id(task_id))
    )
    OR (
      public.get_my_role() = 'ketua'
      AND public.get_task_team_id(task_id) = public.get_my_team_id()
    )
    OR (public.get_my_role() = 'anggota' AND user_id = auth.uid())
  );
