import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';

const markReadSchema = z.object({
  id: z.string().uuid().optional(),
  markAll: z.boolean().optional(),
});

export async function GET() {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from('notifications')
      .select('*')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      return NextResponse.json(
        { error: 'Gagal memuat notifikasi.' },
        { status: 500 }
      );
    }

    const notifications = data ?? [];
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return NextResponse.json({ notifications, unreadCount });
  } catch (err) {
    console.error('[NOTIFICATIONS_GET_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = markReadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    if (parsed.data.markAll) {
      const { error } = await admin
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', profile.id)
        .eq('is_read', false);

      if (error) {
        return NextResponse.json(
          { error: 'Gagal menandai semua notifikasi.' },
          { status: 500 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (parsed.data.id) {
      const { error } = await admin
        .from('notifications')
        .update({ is_read: true })
        .eq('id', parsed.data.id)
        .eq('user_id', profile.id);

      if (error) {
        return NextResponse.json(
          { error: 'Gagal menandai notifikasi.' },
          { status: 500 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { error: 'Sertakan id notifikasi atau markAll.' },
      { status: 400 }
    );
  } catch (err) {
    console.error('[NOTIFICATIONS_PATCH_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
