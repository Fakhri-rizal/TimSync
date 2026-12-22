import { redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { getScopedTasks } from '@/lib/tasks';
import { AppShell } from '@/components/AppShell';
import { TasksClient } from '@/components/TasksClient';
import type { Profile } from '@/types/database';

export default async function TasksPage() {
  const profile = await getCurrentUserProfile();
  if (!profile) redirect('/login');
  if (profile.role === 'admin') redirect('/dashboard');

  const admin = createAdminClient();

  async function loadTeamMembers(): Promise<
    Pick<Profile, 'id' | 'username' | 'full_name'>[]
  > {
    if (!profile) return [];
    if (profile.role === 'ketua' && profile.team_id) {
      const { data } = await admin
        .from('profiles')
        .select('id, username, full_name')
        .eq('team_id', profile.team_id)
        .eq('role', 'anggota')
        .eq('is_active', true)
        .order('full_name', { ascending: true });
      return data ?? [];
    }
    if (profile.role === 'manpro') {
      const { data: teams } = await admin
        .from('teams')
        .select('id')
        .eq('created_by', profile.id);
      const teamIds = (teams ?? []).map((t) => t.id);
      if (teamIds.length === 0) return [];
      const { data } = await admin
        .from('profiles')
        .select('id, username, full_name')
        .in('team_id', teamIds)
        .eq('role', 'anggota')
        .eq('is_active', true)
        .order('full_name', { ascending: true });
      return data ?? [];
    }
    return [];
  }

  const [tasks, teamMembers] = await Promise.all([
    getScopedTasks(profile),
    loadTeamMembers(),
  ]);

  return (
    <AppShell profile={profile}>
      <TasksClient
        role={profile.role}
        currentUserId={profile.id}
        initialTasks={tasks}
        teamMembers={teamMembers}
      />
    </AppShell>
  );
}
