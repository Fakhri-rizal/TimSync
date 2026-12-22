import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile, USERNAME_REGEX } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';

const updateProfileSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(
      USERNAME_REGEX,
      'Username hanya boleh huruf, angka, titik, garis bawah, atau strip (3-30 karakter).'
    ),
  full_name: z
    .string()
    .trim()
    .min(2, 'Nama lengkap minimal 2 karakter')
    .max(80, 'Nama lengkap maksimal 80 karakter'),
  notification_email: z
    .string()
    .trim()
    .email('Format email notifikasi tidak valid')
    .or(z.literal(''))
    .optional(),
});

export async function GET() {
  const profile = await getCurrentUserProfile();
  if (!profile) {
    return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
  }
  return NextResponse.json({ profile });
}

export async function PATCH(request: Request) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const newUsername = parsed.data.username.toLowerCase();
    const newFullName = parsed.data.full_name;
    const newEmail = parsed.data.notification_email?.trim() || null;

    const admin = createAdminClient();

    if (newUsername !== profile.username.toLowerCase()) {
      const dupQuery = admin
        .from('profiles')
        .select('id')
        .ilike('username', newUsername)
        .neq('id', profile.id);

      const { data: existing } = profile.team_id
        ? await dupQuery.eq('team_id', profile.team_id).maybeSingle()
        : await dupQuery.is('team_id', null).maybeSingle();

      if (existing) {
        return NextResponse.json(
          { error: 'Username sudah digunakan.' },
          { status: 409 }
        );
      }
    }

    const { data: updated, error: updateError } = await admin
      .from('profiles')
      .update({
        username: newUsername,
        full_name: newFullName,
        notification_email: newEmail,
      })
      .eq('id', profile.id)
      .select('*, team:teams!profiles_team_id_fkey(*)')
      .single();

    if (updateError) {
      return NextResponse.json(
        { error: 'Gagal menyimpan perubahan profil.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: newUsername,
      actorRole: profile.role,
      teamId: profile.team_id,
      teamName: profile.team?.name ?? null,
      action: 'GANTI_PROFIL',
      targetType: 'profile',
      targetId: profile.id,
      details: {
        username_changed: newUsername !== profile.username.toLowerCase(),
        full_name: newFullName,
      },
    });

    return NextResponse.json({ profile: updated });
  } catch (err) {
    console.error('[PROFILE_PATCH_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
