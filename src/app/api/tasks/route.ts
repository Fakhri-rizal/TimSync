import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { getScopedTaskById, getScopedTasks } from '@/lib/tasks';
import { recordAuditLog } from '@/lib/audit';
import { dispatchNotification } from '@/lib/notifications/dispatch';

const createTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Judul tugas minimal 2 karakter')
    .max(120, 'Judul tugas maksimal 120 karakter'),
  description: z.string().trim().max(4000).optional().default(''),
  priority: z.enum(['rendah', 'sedang', 'tinggi', 'mendesak']),
  deadline: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Format deadline tidak valid.',
  }),
  assignAll: z.boolean().optional().default(false),
  assigneeIds: z.array(z.string().uuid()).optional().default([]),
});

export async function GET() {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const tasks = await getScopedTasks(profile);
    return NextResponse.json({ tasks });
  } catch (err) {
    console.error('[TASKS_GET_ERROR]', err);
    return NextResponse.json(
      { error: 'Gagal memuat daftar tugas.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }
    if (profile.role !== 'ketua' || !profile.team_id) {
      return NextResponse.json(
        { error: 'Hanya Ketua Tim yang dapat membuat tugas.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: teamMembers } = await admin
      .from('profiles')
      .select('id')
      .eq('team_id', profile.team_id)
      .eq('role', 'anggota')
      .eq('is_active', true);

    const activeMemberIds = new Set((teamMembers ?? []).map((m) => m.id));
    let targetIds: string[] = [];

    if (parsed.data.assignAll) {
      targetIds = Array.from(activeMemberIds);
    } else {
      targetIds = Array.from(new Set(parsed.data.assigneeIds)).filter((id) =>
        activeMemberIds.has(id)
      );
    }

    if (targetIds.length === 0) {
      return NextResponse.json(
        {
          error:
            'Pilih minimal satu anggota aktif di tim Anda sebagai penerima tugas.',
        },
        { status: 400 }
      );
    }

    const { data: task, error: taskErr } = await admin
      .from('tasks')
      .insert({
        team_id: profile.team_id,
        title: parsed.data.title,
        description: parsed.data.description,
        priority: parsed.data.priority,
        deadline: new Date(parsed.data.deadline).toISOString(),
        created_by: profile.id,
      })
      .select('*')
      .single();

    if (taskErr || !task) {
      return NextResponse.json(
        { error: 'Gagal membuat tugas.' },
        { status: 500 }
      );
    }

    const assigneeRows = targetIds.map((userId) => ({
      task_id: task.id,
      user_id: userId,
      status: 'belum_dikerjakan',
    }));

    const { error: assignErr } = await admin
      .from('task_assignees')
      .insert(assigneeRows);

    if (assignErr) {
      await admin.from('tasks').delete().eq('id', task.id);
      return NextResponse.json(
        { error: 'Gagal menetapkan penerima tugas.' },
        { status: 500 }
      );
    }

    after(async () => {
      await Promise.all([
        recordAuditLog({
          actorId: profile.id,
          actorUsername: profile.username,
          actorRole: profile.role,
          teamId: profile.team_id,
          teamName: profile.team?.name ?? null,
          action: 'BUAT_TUGAS',
          targetType: 'task',
          targetId: task.id,
          details: {
            title: task.title,
            priority: task.priority,
            deadline: task.deadline,
            assignee_count: targetIds.length,
          },
        }),
        dispatchNotification({
          userIds: targetIds,
          teamId: profile.team_id,
          taskId: task.id,
          type: 'tugas_baru',
          title: 'Tugas Baru Ditetapkan',
          body: `${profile.full_name} menugaskan "${task.title}" kepada Anda.`,
          url: `/tugas/${task.id}`,
        }),
      ]);
    });

    const createdFull = (await getScopedTaskById(profile, task.id)) ?? task;
    return NextResponse.json({ task: createdFull }, { status: 201 });
  } catch (err) {
    console.error('[TASKS_POST_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
