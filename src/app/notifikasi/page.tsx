import { redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { AppShell } from '@/components/AppShell';
import { NotificationsClient } from '@/components/NotificationsClient';
import type { AppNotification } from '@/types/database';

export default async function NotificationsPage() {
  const profile = await getCurrentUserProfile();
  if (!profile) redirect('/login');

  const admin = createAdminClient();
  const { data } = await admin
    .from('notifications')
    .select('*')
    .eq('user_id', profile.id)
    .order('created_at', { ascending: false })
    .limit(100);

  return (
    <AppShell profile={profile}>
      <NotificationsClient
        userId={profile.id}
        username={profile.username}
        initialWhatsappNumber={profile.whatsapp_number ?? null}
        initialWhatsappVerified={profile.whatsapp_verified}
        initialNotifications={(data ?? []) as AppNotification[]}
      />
    </AppShell>
  );
}
