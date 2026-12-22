import { NextResponse, after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { sendWebPushToUsers } from '@/lib/notifications/push';

export const maxDuration = 30;

const TEST_PUSH_COOLDOWN_MS = 30_000;
const DELAY_MS = 15_000;
const lastTestByUser = new Map<string, number>();

export async function POST() {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const now = Date.now();
    const lastSent = lastTestByUser.get(profile.id) ?? 0;
    const elapsed = now - lastSent;
    if (elapsed < TEST_PUSH_COOLDOWN_MS) {
      const waitSec = Math.ceil((TEST_PUSH_COOLDOWN_MS - elapsed) / 1000);
      return NextResponse.json(
        {
          error: `Tunggu ${waitSec} detik lagi sebelum mengirim tes notifikasi berikutnya.`,
        },
        { status: 429 }
      );
    }

    const admin = createAdminClient();
    const { count } = await admin
      .from('push_subscriptions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', profile.id);

    if (!count || count === 0) {
      return NextResponse.json(
        {
          error:
            'Perangkat ini belum mengaktifkan Web Push. Klik "Aktifkan Push" terlebih dahulu.',
        },
        { status: 400 }
      );
    }

    lastTestByUser.set(profile.id, now);

    after(async () => {
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
      await sendWebPushToUsers([profile.id], {
        title: 'Tes Notifikasi TimSync',
        body: 'Notifikasi Web Push berhasil diterima di perangkat Anda.',
        url: '/notifikasi',
      });
    });

    return NextResponse.json({
      ok: true,
      delaySeconds: 15,
    });
  } catch (err) {
    console.error('[PUSH_TEST_ERROR]', err);
    return NextResponse.json(
      { error: 'Gagal menjadwalkan tes notifikasi.' },
      { status: 500 }
    );
  }
}
