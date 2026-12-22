import { redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { AppShell } from '@/components/AppShell';
import { TeamsClient } from '@/components/TeamsClient';
import type { Team } from '@/types/database';

export default async function TeamsPage() {
  const profile = await getCurrentUserProfile();
  if (!profile) redirect('/login');
  if (profile.role !== 'manpro') redirect('/dashboard');

  const admin = createAdminClient();
  const { data: teams } = await admin
    .from('teams')
    .select('*')
    .eq('created_by', profile.id)
    .order('created_at', { ascending: false });

  return (
    <AppShell profile={profile}>
      <TeamsClient initialTeams={(teams ?? []) as Team[]} />
    </AppShell>
  );
}
