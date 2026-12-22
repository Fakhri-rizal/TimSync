import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';

const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z
    .string()
    .min(8, 'Password baru minimal 8 karakter')
    .max(72, 'Password baru maksimal 72 karakter'),
});

export async function POST(request: Request) {
  try {
    const profile = await getCurrentUserProfile({
      allowMustChangePassword: true,
    });
    if (!profile) {
      return NextResponse.json(
        { error: 'Sesi tidak valid.' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const { currentPassword, newPassword } = parsed.data;

    const admin = createAdminClient();

    if (!profile.must_change_password) {
      if (!currentPassword) {
        return NextResponse.json(
          { error: 'Password saat ini wajib diisi.' },
          { status: 400 }
        );
      }
      const { data: authUserData } = await admin.auth.admin.getUserById(
        profile.id
      );
      if (!authUserData.user?.email) {
        return NextResponse.json(
          { error: 'Data autentikasi tidak ditemukan.' },
          { status: 500 }
        );
      }
      const supabase = await createClient();
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: authUserData.user.email,
        password: currentPassword,
      });
      if (verifyError) {
        return NextResponse.json(
          { error: 'Password saat ini tidak sesuai.' },
          { status: 400 }
        );
      }
    }

    const { error: updateAuthError } = await admin.auth.admin.updateUserById(
      profile.id,
      { password: newPassword }
    );

    if (updateAuthError) {
      return NextResponse.json(
        { error: 'Gagal memperbarui password.' },
        { status: 500 }
      );
    }

    const { error: updateProfileError } = await admin
      .from('profiles')
      .update({ must_change_password: false })
      .eq('id', profile.id);

    if (updateProfileError) {
      return NextResponse.json(
        { error: 'Gagal memperbarui status profil.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: profile.team_id,
      teamName: profile.team?.name ?? null,
      action: 'GANTI_PASSWORD',
      targetType: 'profile',
      targetId: profile.id,
      details: { mandatory_first_change: profile.must_change_password },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[CHANGE_PASSWORD_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
