import * as webpush from 'web-push';
import { createAdminClient } from '@/lib/supabase/admin';

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
}

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject =
    process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@timsync.local';

  if (!publicKey || !privateKey) {
    return false;
  }

  if (!subject.startsWith('mailto:') && !subject.startsWith('https://')) {
    console.error(
      '[VAPID_CONFIG_ERROR] VAPID_SUBJECT harus diawali mailto: atau https://'
    );
    return false;
  }

  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return true;
}

/**
 * Mengirim Web Push VAPID ke seluruh perangkat terdaftar milik userIds.
 * Jika kunci VAPID belum diisi, menulis simulasi pengiriman ke log server.
 */
export async function sendWebPushToUsers(
  userIds: string[],
  payload: PushPayload
): Promise<void> {
  if (userIds.length === 0) return;

  const admin = createAdminClient();
  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .in('user_id', userIds);

  if (!subs || subs.length === 0) {
    if (!ensureVapidConfigured()) {
      console.info('[SIMULASI WEB PUSH]', {
        userIds,
        title: payload.title,
        body: payload.body,
        url: payload.url ?? '/',
      });
    }
    return;
  }

  if (!ensureVapidConfigured()) {
    console.info('[SIMULASI WEB PUSH]', {
      subscriptionCount: subs.length,
      userIds,
      title: payload.title,
      body: payload.body,
      url: payload.url ?? '/',
    });
    return;
  }

  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? '/notifikasi',
  });

  await Promise.all(
    subs.map(async (sub) => {
      const sentAt = new Date().toISOString();
      try {
        const result = await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          serialized,
          {
            TTL: 86400,
            urgency: 'high',
          }
        );
        console.info('[WEB_PUSH_SENT]', {
          sentAt,
          statusCode: result.statusCode,
        });
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode: unknown }).statusCode)
            : 0;
        console.error('[WEB_PUSH_ERROR]', {
          sentAt,
          statusCode,
        });
        if (statusCode === 404 || statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('id', sub.id);
        }
      }
    })
  );
}
