import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { getScopedTaskById } from '@/lib/tasks';
import { recordAuditLog } from '@/lib/audit';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { TASK_STATUS_LABELS } from '@/types/database';

const assigneeMutationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_status'),
    status: z.enum(['belum_dikerjakan', 'sedang_dikerjakan', 'menunggu_review']),
  }),
  z.object({
    action: z.literal('toggle_blocked'),
    is_blocked: z.boolean(),
    blocked_reason: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal('save_link_evidence'),
    evidence_url: z
      .string()
      .trim()
      .url('URL bukti harus diawali http:// atau https://')
      .refine(
        (val) => val.startsWith('http://') || val.startsWith('https://'),
        'URL bukti harus memakai protokol http atau https.'
      ),
  }),
  z.object({
    action: z.literal('approve'),
    assignee_user_id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('return_task'),
    assignee_user_id: z.string().uuid(),
    return_note: z
      .string()
      .trim()
      .min(3, 'Catatan pengembalian wajib diisi minimal 3 karakter.')
      .max(1000),
  }),
]);

export async function PATCH(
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

    const body = await request.json();
    const parsed = assigneeMutationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const data = parsed.data;

    if (data.action === 'approve' || data.action === 'return_task') {
      if (profile.role !== 'ketua' || task.team_id !== profile.team_id) {
        return NextResponse.json(
          { error: 'Hanya Ketua Tim yang dapat menyetujui atau mengembalikan tugas.' },
          { status: 403 }
        );
      }

      const targetAssignee = task.assignees.find(
        (a) => a.user_id === data.assignee_user_id
      );
      if (!targetAssignee) {
        return NextResponse.json(
          { error: 'Penerima tugas tidak ditemukan.' },
          { status: 404 }
        );
      }
      if (targetAssignee.status !== 'menunggu_review') {
        return NextResponse.json(
          { error: 'Hanya tugas berstatus Menunggu Review yang dapat direview.' },
          { status: 400 }
        );
      }

      if (data.action === 'approve') {
        const { error } = await admin
          .from('task_assignees')
          .update({
            status: 'selesai',
            is_blocked: false,
            blocked_reason: null,
            reviewed_by: profile.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq('task_id', taskId)
          .eq('user_id', data.assignee_user_id);

        if (error) {
          return NextResponse.json(
            { error: 'Gagal menyetujui tugas.' },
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
              action: 'SETUJUI_TUGAS',
              targetType: 'task',
              targetId: taskId,
              details: {
                assignee_user_id: data.assignee_user_id,
                title: task.title,
              },
            }),
            dispatchNotification({
              userIds: [data.assignee_user_id],
              teamId: task.team_id,
              taskId,
              type: 'ubah_status',
              title: 'Tugas Disetujui Selesai',
              body: `${profile.full_name} menyetujui tugas "${task.title}" sebagai Selesai.`,
              url: `/tugas/${taskId}`,
            }),
          ]);
        });
      } else {
        const { error } = await admin
          .from('task_assignees')
          .update({
            status: 'sedang_dikerjakan',
            return_note: data.return_note,
            reviewed_by: profile.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq('task_id', taskId)
          .eq('user_id', data.assignee_user_id);

        if (error) {
          return NextResponse.json(
            { error: 'Gagal mengembalikan tugas.' },
            { status: 500 }
          );
        }

        await admin.from('task_notes').insert({
          task_id: taskId,
          team_id: task.team_id,
          author_id: profile.id,
          content: data.return_note,
          is_return_note: true,
        });

        after(async () => {
          await Promise.all([
            recordAuditLog({
              actorId: profile.id,
              actorUsername: profile.username,
              actorRole: profile.role,
              teamId: task.team_id,
              teamName: task.team?.name ?? null,
              action: 'KEMBALIKAN_TUGAS',
              targetType: 'task',
              targetId: taskId,
              details: {
                assignee_user_id: data.assignee_user_id,
                return_note: data.return_note,
                title: task.title,
              },
            }),
            dispatchNotification({
              userIds: [data.assignee_user_id],
              teamId: task.team_id,
              taskId,
              type: 'ubah_status',
              title: 'Tugas Dikembalikan Ketua',
              body: `${profile.full_name} mengembalikan tugas "${task.title}": ${data.return_note}`,
              url: `/tugas/${taskId}`,
            }),
          ]);
        });
      }

      const updatedTask = await getScopedTaskById(profile, taskId);
      return NextResponse.json({ task: updatedTask });
    }

    // Aksi milik Anggota pada tugasnya sendiri
    const ownAssignment = task.assignees.find((a) => a.user_id === profile.id);
    if (!ownAssignment) {
      return NextResponse.json(
        { error: 'Anda tidak ditugaskan pada tugas ini.' },
        { status: 403 }
      );
    }

    if (data.action === 'update_status') {
      if (ownAssignment.status === 'selesai') {
        return NextResponse.json(
          { error: 'Tugas yang sudah disetujui Selesai tidak dapat diubah.' },
          { status: 400 }
        );
      }

      const { error } = await admin
        .from('task_assignees')
        .update({ status: data.status })
        .eq('task_id', taskId)
        .eq('user_id', profile.id);

      if (error) {
        return NextResponse.json(
          { error: 'Gagal mengubah status tugas.' },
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
            action: 'UBAH_STATUS_TUGAS',
            targetType: 'task',
            targetId: taskId,
            details: {
              from: ownAssignment.status,
              to: data.status,
              title: task.title,
            },
          }),
          dispatchNotification({
            userIds: task.created_by !== profile.id ? [task.created_by] : [],
            teamId: task.team_id,
            taskId,
            type: 'ubah_status',
            title: 'Perubahan Status Tugas',
            body: `${profile.full_name} mengubah status "${task.title}" menjadi ${TASK_STATUS_LABELS[data.status]}.`,
            url: `/tugas/${taskId}`,
          }),
        ]);
      });
    } else if (data.action === 'toggle_blocked') {
      if (data.is_blocked && !data.blocked_reason?.trim()) {
        return NextResponse.json(
          { error: 'Alasan kendala wajib diisi jika menandai Terkendala.' },
          { status: 400 }
        );
      }

      const { error } = await admin
        .from('task_assignees')
        .update({
          is_blocked: data.is_blocked,
          blocked_reason: data.is_blocked
            ? data.blocked_reason!.trim()
            : null,
        })
        .eq('task_id', taskId)
        .eq('user_id', profile.id);

      if (error) {
        return NextResponse.json(
          { error: 'Gagal memperbarui status kendala.' },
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
            action: data.is_blocked ? 'TANDAI_TERKENDALA' : 'HAPUS_TERKENDALA',
            targetType: 'task',
            targetId: taskId,
            details: {
              reason: data.is_blocked ? data.blocked_reason : null,
              title: task.title,
            },
          }),
          ...(data.is_blocked && task.created_by !== profile.id
            ? [
                dispatchNotification({
                  userIds: [task.created_by],
                  teamId: task.team_id,
                  taskId,
                  type: 'ubah_status',
                  title: 'Tugas Terkendala',
                  body: `${profile.full_name} melaporkan kendala pada "${task.title}": ${data.blocked_reason}`,
                  url: `/tugas/${taskId}`,
                }),
              ]
            : []),
        ]);
      });
    } else if (data.action === 'save_link_evidence') {
      const { error } = await admin
        .from('task_assignees')
        .update({
          evidence_url: data.evidence_url,
          evidence_type: 'link',
        })
        .eq('task_id', taskId)
        .eq('user_id', profile.id);

      if (error) {
        return NextResponse.json(
          { error: 'Gagal menyimpan tautan bukti.' },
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
        details: { evidence_type: 'link', title: task.title },
      });
    }

    const updatedTask = await getScopedTaskById(profile, taskId);
    return NextResponse.json({ task: updatedTask });
  } catch (err) {
    console.error('[ASSIGNEE_PATCH_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
