import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { getScopedTaskById } from '@/lib/tasks';
import { recordAuditLog } from '@/lib/audit';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export async function POST(
  request: Request,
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

    const ownAssignment = task.assignees.find((a) => a.user_id === profile.id);
    if (!ownAssignment) {
      return NextResponse.json(
        { error: 'Hanya penerima tugas yang dapat mengunggah bukti.' },
        { status: 403 }
      );
    }

    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'File bukti wajib dipilih.' },
        { status: 400 }
      );
    }

    if (!ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: 'Tipe file harus JPG, PNG, WEBP, atau PDF.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'Ukuran file maksimal 5 MB.' },
        { status: 400 }
      );
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${task.team_id}/${task.id}/${profile.id}/${Date.now()}-${safeName}`;
    const arrayBuffer = await file.arrayBuffer();

    const admin = createAdminClient();
    const { error: uploadErr } = await admin.storage
      .from('task-evidence')
      .upload(storagePath, Buffer.from(arrayBuffer), {
        contentType: file.type,
        upsert: false,
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: 'Gagal mengunggah file ke penyimpanan.' },
        { status: 500 }
      );
    }

    const { error: updateErr } = await admin
      .from('task_assignees')
      .update({
        evidence_url: storagePath,
        evidence_type: 'file',
      })
      .eq('task_id', taskId)
      .eq('user_id', profile.id);

    if (updateErr) {
      return NextResponse.json(
        { error: 'Gagal menyimpan referensi bukti.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: task.team_id,
      teamName: task.team?.name ?? null,
      action: 'UNGGAH_BUKTI',
      targetType: 'task',
      targetId: taskId,
      details: {
        evidence_type: 'file',
        file_name: safeName,
        file_size: file.size,
        title: task.title,
      },
    });

    const updatedTask = await getScopedTaskById(profile, taskId);
    return NextResponse.json({ task: updatedTask });
  } catch (err) {
    console.error('[EVIDENCE_UPLOAD_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}

export async function GET(
  request: Request,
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
        { error: 'Anda tidak berwenang mengakses lampiran ini.' },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const pathParam = url.searchParams.get('path');
    if (!pathParam || !pathParam.startsWith(`${task.team_id}/${task.id}/`)) {
      return NextResponse.json(
        { error: 'Path lampiran tidak valid untuk tugas ini.' },
        { status: 403 }
      );
    }

    const admin = createAdminClient();
    const { data, error } = await admin.storage
      .from('task-evidence')
      .createSignedUrl(pathParam, 60);

    if (error || !data?.signedUrl) {
      return NextResponse.json(
        { error: 'Gagal membuat tautan unduhan.' },
        { status: 500 }
      );
    }

    return NextResponse.redirect(data.signedUrl);
  } catch (err) {
    console.error('[EVIDENCE_GET_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
