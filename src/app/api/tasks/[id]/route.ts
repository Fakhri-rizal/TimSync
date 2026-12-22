import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { getScopedTaskById } from '@/lib/tasks';
import { recordAuditLog } from '@/lib/audit';

const updateTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Judul tugas minimal 2 karakter')
    .max(120, 'Judul tugas maksimal 120 karakter')
    .optional(),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(['rendah', 'sedang', 'tinggi', 'mendesak']).optional(),
  deadline: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Format deadline tidak valid.',
    })
    .optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const { id } = await context.params;
    const task = await getScopedTaskById(profile, id);
    if (!task) {
      return NextResponse.json(
        { error: 'Tugas tidak ditemukan atau Anda tidak memiliki akses.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ task });
  } catch (err) {
    console.error('[TASK_GET_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }
    if (profile.role !== 'ketua' || !profile.team_id) {
      return NextResponse.json(
        { error: 'Hanya Ketua Tim yang dapat mengubah detail tugas.' },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const existing = await getScopedTaskById(profile, id);
    if (!existing || existing.team_id !== profile.team_id) {
      return NextResponse.json(
        { error: 'Tugas tidak ditemukan.' },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = updateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.title !== undefined) updates.title = parsed.data.title;
    if (parsed.data.description !== undefined)
      updates.description = parsed.data.description;
    if (parsed.data.priority !== undefined)
      updates.priority = parsed.data.priority;
    if (parsed.data.deadline !== undefined)
      updates.deadline = new Date(parsed.data.deadline).toISOString();

    const admin = createAdminClient();
    const { error } = await admin.from('tasks').update(updates).eq('id', id);
    if (error) {
      return NextResponse.json(
        { error: 'Gagal memperbarui tugas.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: profile.team_id,
      teamName: profile.team?.name ?? null,
      action: 'UBAH_TUGAS',
      targetType: 'task',
      targetId: id,
      details: updates,
    });

    const updated = await getScopedTaskById(profile, id);
    return NextResponse.json({ task: updated });
  } catch (err) {
    console.error('[TASK_PATCH_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }
    if (profile.role !== 'ketua' || !profile.team_id) {
      return NextResponse.json(
        { error: 'Hanya Ketua Tim yang dapat menghapus tugas.' },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const existing = await getScopedTaskById(profile, id);
    if (!existing || existing.team_id !== profile.team_id) {
      return NextResponse.json(
        { error: 'Tugas tidak ditemukan.' },
        { status: 404 }
      );
    }

    const admin = createAdminClient();
    const { error } = await admin.from('tasks').delete().eq('id', id);
    if (error) {
      return NextResponse.json(
        { error: 'Gagal menghapus tugas.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: profile.team_id,
      teamName: profile.team?.name ?? null,
      action: 'HAPUS_TUGAS',
      targetType: 'task',
      targetId: id,
      details: { title: existing.title },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[TASK_DELETE_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
