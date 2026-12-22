import { createAdminClient } from '@/lib/supabase/admin';
import type { Profile, Task } from '@/types/database';

const TASK_SELECT = `
  *,
  creator:profiles!tasks_created_by_fkey(id, username, full_name),
  team:teams(id, name, code),
  assignees:task_assignees(
    *,
    user:profiles!task_assignees_user_id_fkey(id, username, full_name, role)
  )
`;

/**
 * Mengambil daftar tugas sesuai hak akses dan isolasi tim pengguna.
 */
export async function getScopedTasks(profile: Profile): Promise<Task[]> {
  const admin = createAdminClient();

  if (profile.role === 'admin') {
    const { data } = await admin
      .from('tasks')
      .select(TASK_SELECT)
      .order('deadline', { ascending: true });
    return (data ?? []) as Task[];
  }

  if (profile.role === 'manpro') {
    const { data: myTeams } = await admin
      .from('teams')
      .select('id')
      .eq('created_by', profile.id);
    const teamIds = (myTeams ?? []).map((t) => t.id);
    if (teamIds.length === 0) return [];

    const { data } = await admin
      .from('tasks')
      .select(TASK_SELECT)
      .in('team_id', teamIds)
      .order('deadline', { ascending: true });
    return (data ?? []) as Task[];
  }

  if (profile.role === 'ketua') {
    if (!profile.team_id) return [];
    const { data } = await admin
      .from('tasks')
      .select(TASK_SELECT)
      .eq('team_id', profile.team_id)
      .order('deadline', { ascending: true });
    return (data ?? []) as Task[];
  }

  if (!profile.team_id) return [];
  const { data: myAssigns } = await admin
    .from('task_assignees')
    .select('task_id')
    .eq('user_id', profile.id);
  const taskIds = (myAssigns ?? []).map((a) => a.task_id);
  if (taskIds.length === 0) return [];

  const { data } = await admin
    .from('tasks')
    .select(TASK_SELECT)
    .eq('team_id', profile.team_id)
    .in('id', taskIds)
    .order('deadline', { ascending: true });

  const tasks = (data ?? []) as Task[];
  return tasks.map((t) => ({
    ...t,
    assignees: t.assignees.filter((a) => a.user_id === profile.id),
  }));
}

/**
 * Mengambil satu tugas dan memverifikasi bahwa pengguna berwenang mengaksesnya.
 */
export async function getScopedTaskById(
  profile: Profile,
  taskId: string
): Promise<Task | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from('tasks')
    .select(TASK_SELECT)
    .eq('id', taskId)
    .maybeSingle();

  if (!data) return null;
  const task = data as Task;

  if (profile.role === 'admin') return task;

  if (profile.role === 'manpro') {
    const { data: team } = await admin
      .from('teams')
      .select('id')
      .eq('id', task.team_id)
      .eq('created_by', profile.id)
      .maybeSingle();
    return team ? task : null;
  }

  if (profile.role === 'ketua') {
    return task.team_id === profile.team_id ? task : null;
  }

  if (task.team_id !== profile.team_id) return null;
  const ownAssignment = task.assignees.find((a) => a.user_id === profile.id);
  if (!ownAssignment) return null;

  return {
    ...task,
    assignees: [ownAssignment],
  };
}
