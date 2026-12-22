import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile, USERNAME_REGEX } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';

const WHATSAPP_REGEX = /^628[0-9]{7,13}$/;

function normalizeWhatsApp(raw?: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[\s\-().]/g, '');
  if (!digits) return null;
  if (digits.startsWith('+62')) {
    digits = '62' + digits.slice(3);
  } else if (digits.startsWith('08')) {
    digits = '62' + digits.slice(1);
  }
  return digits;
}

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
  whatsapp_number: z.string().trim().optional().nullable(),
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
    const normalizedWa = normalizeWhatsApp(parsed.data.whatsapp_number);

    if (normalizedWa && !WHATSAPP_REGEX.test(normalizedWa)) {
      return NextResponse.json(
        {
          error:
            'Nomor WhatsApp harus berformat 628... (10-16 digit angka, contoh: 6281234567890).',
        },
        { status: 400 }
      );
    }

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

    if (normalizedWa && normalizedWa !== profile.whatsapp_number) {
      const { data: waOwner } = await admin
        .from('profiles')
        .select('id')
        .eq('whatsapp_number', normalizedWa)
        .neq('id', profile.id)
        .maybeSingle();

      if (waOwner) {
        return NextResponse.json(
          {
            error:
              'Nomor WhatsApp tersebut sudah terhubung ke akun lain. Gunakan nomor milik Anda sendiri.',
          },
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
        whatsapp_number: normalizedWa,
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
        whatsapp_configured: Boolean(normalizedWa),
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
