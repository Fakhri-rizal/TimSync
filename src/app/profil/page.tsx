import { redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { AppShell } from '@/components/AppShell';
import { ProfileClient } from '@/components/ProfileClient';

export default async function ProfilePage() {
  const profile = await getCurrentUserProfile();
  if (!profile) redirect('/login');

  return (
    <AppShell profile={profile}>
      <ProfileClient initialProfile={profile} />
    </AppShell>
  );
}
