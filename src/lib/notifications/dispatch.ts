import { createAdminClient } from '@/lib/supabase/admin';
import type { NotificationType } from '@/types/database';
import { sendEmailNotification } from '@/lib/notifications/email';
import { sendWebPushToUsers } from '@/lib/notifications/push';
import { sendWhatsAppNotification } from '@/lib/notifications/whatsapp';

export interface DispatchNotificationInput {
  userIds: string[];
  teamId?: string | null;
  taskId?: string | null;
  type: NotificationType;
  title: string;
  body: string;
  url?: string;
}

/**
 * Mengirim notifikasi ke semua kanal secara terisolasi (Promise.allSettled):
 * 1) Dalam aplikasi (tabel notifications + Realtime)
 * 2) WhatsApp (hanya ke akun dengan whatsapp_verified = true)
 * 3) Email (Resend atau simulasi log)
 * 4) Web Push (VAPID atau simulasi log)
 * Kegagalan salah satu kanal tidak pernah menggagalkan aksi utama.
 */
export async function dispatchNotification(
  input: DispatchNotificationInput
): Promise<void> {
  const uniqueUserIds = Array.from(new Set(input.userIds)).filter(Boolean);
  if (uniqueUserIds.length === 0) return;

  const admin = createAdminClient();

  try {
    const rows = uniqueUserIds.map((userId) => ({
      user_id: userId,
      team_id: input.teamId ?? null,
      task_id: input.taskId ?? null,
      type: input.type,
      title: input.title,
      body: input.body,
      is_read: false,
    }));

    const { error: insertErr } = await admin.from('notifications').insert(rows);
    if (insertErr) {
      console.error('[NOTIFICATION_INSERT_FAILED]', insertErr.message);
    }

    const { data: recipients } = await admin
      .from('profiles')
      .select(
        'id, notification_email, whatsapp_number, whatsapp_verified, is_active'
      )
      .in('id', uniqueUserIds)
      .eq('is_active', true);

    const activeIds = (recipients ?? []).map((r) => r.id);
    const emailTargets = (recipients ?? [])
      .map((r) => r.notification_email)
      .filter((email): email is string => Boolean(email && email.trim()));
    const whatsappTargets = (recipients ?? [])
      .filter((r) => r.whatsapp_verified === true && r.whatsapp_number)
      .map((r) => r.whatsapp_number as string);

    const targetUrl =
      input.url ?? (input.taskId ? `/tugas/${input.taskId}` : '/notifikasi');

    await Promise.allSettled([
      sendWebPushToUsers(activeIds, {
        title: input.title,
        body: input.body,
        url: targetUrl,
      }),
      ...whatsappTargets.map((wa) =>
        sendWhatsAppNotification({
          to: wa,
          title: input.title,
          body: input.body,
          url: targetUrl,
        })
      ),
      ...emailTargets.map((email) =>
        sendEmailNotification({
          to: email,
          subject: `[TimSync] ${input.title}`,
          text: input.body,
          url: targetUrl,
        })
      ),
    ]);
  } catch (err) {
    console.error('[DISPATCH_NOTIFICATION_ERROR]', err);
  }
}
