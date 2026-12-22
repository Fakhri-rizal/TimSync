import { redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { AppShell } from '@/components/AppShell';
import { UsersClient } from '@/components/UsersClient';
import type { Profile, Team } from '@/types/database';

export default async function UsersPage() {
  const profile = await getCurrentUserProfile();
  if (!profile) redirect('/login');
  if (profile.role === 'anggota') redirect('/dashboard');

  const admin = createAdminClient();
  let users: Profile[] = [];
  let teams: Team[] = [];

  if (profile.role === 'admin') {
    const { data } = await admin
      .from('profiles')
      .select('*, team:teams!profiles_team_id_fkey(*)')
      .eq('role', 'manpro')
      .order('created_at', { ascending: false });
    users = (data ?? []) as Profile[];
  } else if (profile.role === 'manpro') {
    const { data: myTeams } = await admin
      .from('teams')
      .select('*')
      .eq('created_by', profile.id)
      .order('created_at', { ascending: false });
    teams = (myTeams ?? []) as Team[];
    const teamIds = teams.map((t) => t.id);
    if (teamIds.length > 0) {
      const { data } = await admin
        .from('profiles')
        .select('*, team:teams!profiles_team_id_fkey(*)')
        .in('team_id', teamIds)
        .in('role', ['ketua', 'anggota'])
        .order('created_at', { ascending: false });
      users = (data ?? []) as Profile[];
    }
  } else if (profile.role === 'ketua' && profile.team_id) {
    const { data } = await admin
      .from('profiles')
      .select('*, team:teams!profiles_team_id_fkey(*)')
      .eq('team_id', profile.team_id)
      .eq('role', 'anggota')
      .order('created_at', { ascending: false });
    users = (data ?? []) as Profile[];
  }

  return (
    <AppShell profile={profile}>
      <UsersClient
        actorRole={profile.role}
        initialUsers={users}
        teams={teams}
      />
    </AppShell>
  );
}
