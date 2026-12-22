-- TimSync: Index tambahan untuk mempercepat query tim, profil, dan tugas
CREATE INDEX IF NOT EXISTS idx_teams_created_by ON public.teams(created_by);
CREATE INDEX IF NOT EXISTS idx_profiles_team_role_active ON public.profiles(team_id, role, is_active);
CREATE INDEX IF NOT EXISTS idx_task_assignees_task_user ON public.task_assignees(task_id, user_id);
