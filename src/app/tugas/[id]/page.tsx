import { notFound, redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { getScopedTaskById } from '@/lib/tasks';
import { AppShell } from '@/components/AppShell';
import { TaskDetailClient } from '@/components/TaskDetailClient';
import type { TaskNote, TaskReminder } from '@/types/database';

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await getCurrentUserProfile();
  if (!profile) redirect('/login');
  if (profile.role === 'admin') redirect('/dashboard');

  const { id } = await params;
  const admin = createAdminClient();

  const [task, notesRes, remindersRes] = await Promise.all([
    getScopedTaskById(profile, id),
    admin
      .from('task_notes')
      .select(
        '*, author:profiles!task_notes_author_id_fkey(id, username, full_name, role)'
      )
      .eq('task_id', id)
      .order('created_at', { ascending: true }),
    profile.role === 'ketua' || profile.role === 'manpro'
      ? admin.from('task_reminders').select('*').eq('task_id', id)
      : Promise.resolve({ data: [] }),
  ]);

  if (!task) notFound();

  return (
    <AppShell profile={profile}>
      <TaskDetailClient
        role={profile.role}
        currentUserId={profile.id}
        initialTask={task}
        initialNotes={(notesRes.data ?? []) as TaskNote[]}
        initialReminders={(remindersRes.data ?? []) as TaskReminder[]}
      />
    </AppShell>
  );
}
