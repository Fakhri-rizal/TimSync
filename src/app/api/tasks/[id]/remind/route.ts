import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { getScopedTaskById } from '@/lib/tasks';
import { recordAuditLog } from '@/lib/audit';
import { dispatchNotification } from '@/lib/notifications/dispatch';

const remindSchema = z.object({
  recipient_id: z.string().uuid(),
});

const COOLDOWN_MS = 3 * 60 * 60 * 1000; // 3 jam

function formatRemainingTime(ms: number): string {
  const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours} jam ${minutes} menit`;
  }
  if (minutes > 0) {
    return `${minutes} menit ${seconds} detik`;
  }
  return `${seconds} detik`;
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
    if (profile.role !== 'ketua' && profile.role !== 'manpro') {
      return NextResponse.json(
        { error: 'Hanya Ketua Tim atau Manpro yang dapat mengirim pengingat.' },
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
    const parsed = remindSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'ID penerima tidak valid.' },
        { status: 400 }
      );
    }

    const recipientId = parsed.data.recipient_id;
    const assignee = task.assignees.find((a) => a.user_id === recipientId);
    if (!assignee) {
      return NextResponse.json(
        { error: 'Pengguna bukan penerima tugas ini.' },
        { status: 404 }
      );
    }
    if (assignee.status === 'selesai') {
      return NextResponse.json(
        { error: 'Tugas untuk penerima ini sudah berstatus Selesai.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const thresholdIso = new Date(nowMs - COOLDOWN_MS).toISOString();

    // Pola atomik anti race-condition: coba INSERT dulu jika belum ada baris
    let savedReminder = null;
    const { data: insertedRow, error: insertErr } = await admin
      .from('task_reminders')
      .insert({
        task_id: taskId,
        recipient_id: recipientId,
        sender_id: profile.id,
        last_reminded_at: nowIso,
      })
      .select('*')
      .single();

    if (!insertErr && insertedRow) {
      savedReminder = insertedRow;
    } else if (insertErr?.code === '23505') {
      // Sudah ada baris: lakukan UPDATE kondisional atomik hanya jika sudah lewat 3 jam
      const { data: updatedRow } = await admin
        .from('task_reminders')
        .update({
          sender_id: profile.id,
          last_reminded_at: nowIso,
        })
        .eq('task_id', taskId)
        .eq('recipient_id', recipientId)
        .lte('last_reminded_at', thresholdIso)
        .select('*')
        .maybeSingle();

      if (!updatedRow) {
        const { data: currentRow } = await admin
          .from('task_reminders')
          .select('last_reminded_at')
          .eq('task_id', taskId)
          .eq('recipient_id', recipientId)
          .maybeSingle();
        const lastMs = currentRow
          ? new Date(currentRow.last_reminded_at).getTime()
          : nowMs;
        const remainingMs = Math.max(1000, lastMs + COOLDOWN_MS - nowMs);
        return NextResponse.json(
          {
            error: `Pengingat sudah dikirim. Tunggu ${formatRemainingTime(remainingMs)} lagi.`,
            remainingMs,
            nextAvailableAt: new Date(lastMs + COOLDOWN_MS).toISOString(),
          },
          { status: 429 }
        );
      }
      savedReminder = updatedRow;
    } else {
      return NextResponse.json(
        { error: 'Gagal menyimpan pengingat.' },
        { status: 500 }
      );
    }

    after(async () => {
      await Promise.all([
        recordAuditLog({
          actorId: profile.id,
          actorUsername: profile.username,
          actorRole: profile.role,
          teamId: task.team_id,
          teamName: task.team?.name ?? null,
          action: 'INGATKAN',
          targetType: 'task',
          targetId: taskId,
          details: {
            recipient_id: recipientId,
            title: task.title,
          },
        }),
        dispatchNotification({
          userIds: [recipientId],
          teamId: task.team_id,
          taskId,
          type: 'ingatkan',
          title: 'Pengingat Tugas',
          body: `${profile.full_name} mengingatkan Anda untuk menyelesaikan tugas "${task.title}".`,
          url: `/tugas/${taskId}`,
        }),
      ]);
    });

    return NextResponse.json({
      ok: true,
      reminder: savedReminder,
      nextAvailableAt: new Date(nowMs + COOLDOWN_MS).toISOString(),
    });
  } catch (err) {
    console.error('[REMIND_POST_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
