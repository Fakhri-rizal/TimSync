import { redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { AppShell } from '@/components/AppShell';
import { AuditLogsClient } from '@/components/AuditLogsClient';
import type { AuditLog, Team } from '@/types/database';

export default async function AuditLogsPage() {
  const profile = await getCurrentUserProfile();
  if (!profile) redirect('/login');
  if (profile.role !== 'admin') redirect('/dashboard');

  const admin = createAdminClient();
  const [logsRes, teamsRes] = await Promise.all([
    admin
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200),
    admin
      .from('teams')
      .select('id, name, code')
      .order('name', { ascending: true }),
  ]);

  return (
    <AppShell profile={profile}>
      <AuditLogsClient
        initialLogs={(logsRes.data ?? []) as AuditLog[]}
        teams={(teamsRes.data ?? []) as Pick<Team, 'id' | 'name' | 'code'>[]}
      />
    </AppShell>
  );
}
