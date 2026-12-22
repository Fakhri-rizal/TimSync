import { notFound, redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { getScopedTaskById } from '@/lib/tasks';
import { AppShell } from '@/components/AppShell';
import { TaskDetailClient } from '@/components/TaskDetailClient';

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await getCurrentUserProfile();
  if (!profile) redirect('/login');
  if (profile.role === 'admin') redirect('/dashboard');

  const { id } = await params;
  const task = await getScopedTaskById(profile, id);
  if (!task) notFound();

  return (
    <AppShell profile={profile}>
      <TaskDetailClient
        role={profile.role}
        currentUserId={profile.id}
        initialTask={task}
      />
    </AppShell>
  );
}
