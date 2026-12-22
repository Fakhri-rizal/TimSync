import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { getScopedTaskById } from '@/lib/tasks';
import { recordAuditLog } from '@/lib/audit';

const createNoteSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Isi note tidak boleh kosong.')
    .max(2000, 'Note maksimal 2000 karakter.'),
});

const NOTE_SELECT = `
  *,
  author:profiles!task_notes_author_id_fkey(id, username, full_name, role)
`;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const { id: taskId } = await context.params;
    const task = await getScopedTaskById(profile, taskId);
    if (!task) {
      return NextResponse.json(
        { error: 'Tugas tidak ditemukan atau Anda tidak memiliki akses.' },
        { status: 404 }
      );
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from('task_notes')
      .select(NOTE_SELECT)
      .eq('task_id', taskId)
      .order('created_at', { ascending: true });

    if (error) {
      return NextResponse.json(
        { error: 'Gagal memuat note tugas.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ notes: data ?? [] });
  } catch (err) {
    console.error('[TASK_NOTES_GET_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }
    if (profile.role === 'admin') {
      return NextResponse.json(
        { error: 'Admin tidak mengirim note pada tugas.' },
        { status: 403 }
      );
    }

    const { id: taskId } = await context.params;
    const task = await getScopedTaskById(profile, taskId);
    if (!task) {
      return NextResponse.json(
        { error: 'Tugas tidak ditemukan atau Anda tidak memiliki akses.' },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = createNoteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: created, error } = await admin
      .from('task_notes')
      .insert({
        task_id: taskId,
        team_id: task.team_id,
        author_id: profile.id,
        content: parsed.data.content,
        is_return_note: false,
      })
      .select(NOTE_SELECT)
      .single();

    if (error || !created) {
      return NextResponse.json(
        { error: 'Gagal menyimpan note.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: task.team_id,
      teamName: task.team?.name ?? null,
      action: 'TAMBAH_NOTE',
      targetType: 'task',
      targetId: taskId,
      details: {
        title: task.title,
        note_id: created.id,
      },
    });

    return NextResponse.json({ note: created }, { status: 201 });
  } catch (err) {
    console.error('[TASK_NOTES_POST_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
