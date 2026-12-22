import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { recordAuditLog } from '@/lib/audit';
import { LAST_ACTIVE_COOKIE, signLastActiveCookie } from '@/lib/session-cookie';

const loginSchema = z.object({
  mode: z.enum(['team', 'management']),
  teamCode: z.string().optional(),
  username: z.string().trim().min(3, 'Username minimal 3 karakter'),
  password: z.string().min(1, 'Password wajib diisi'),
});

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const { mode, teamCode, username, password } = parsed.data;
    const cleanUsername = username.trim().toLowerCase();
    const admin = createAdminClient();

    let targetTeamId: string | null = null;
    let targetTeamName: string | null = null;

    if (mode === 'team') {
      const cleanCode = (teamCode ?? '').trim().toUpperCase();
      if (!cleanCode) {
        return NextResponse.json(
          { error: 'Kode tim wajib diisi untuk Ketua dan Anggota.' },
          { status: 400 }
        );
      }

      const { data: team } = await admin
        .from('teams')
        .select('id, code, name, is_active')
        .eq('code', cleanCode)
        .maybeSingle();

      if (!team) {
        await recordAuditLog({
          actorUsername: cleanUsername,
          actorRole: 'sistem',
          action: 'LOGIN_GAGAL',
          details: { reason: 'kode_tim_tidak_ditemukan', team_code: cleanCode },
        });
        return NextResponse.json(
          { error: 'Kode tim, username, atau password salah.' },
          { status: 401 }
        );
      }

      if (!team.is_active) {
        return NextResponse.json(
          { error: 'Tim ini sedang dinonaktifkan.' },
          { status: 403 }
        );
      }

      targetTeamId = team.id;
      targetTeamName = team.name;
    }

    const profileQuery = admin
      .from('profiles')
      .select('*')
      .ilike('username', cleanUsername);

    const { data: profile } =
      mode === 'team'
        ? await profileQuery
            .eq('team_id', targetTeamId!)
            .in('role', ['ketua', 'anggota'])
            .maybeSingle()
        : await profileQuery
            .is('team_id', null)
            .in('role', ['admin', 'manpro'])
            .maybeSingle();

    if (!profile) {
      await recordAuditLog({
        actorUsername: cleanUsername,
        actorRole: 'sistem',
        teamId: targetTeamId,
        teamName: targetTeamName,
        action: 'LOGIN_GAGAL',
        details: { reason: 'akun_tidak_ditemukan', mode },
      });
      return NextResponse.json(
        {
          error:
            mode === 'team'
              ? 'Kode tim, username, atau password salah.'
              : 'Username atau password salah.',
        },
        { status: 401 }
      );
    }

    if (!profile.is_active) {
      await recordAuditLog({
        actorId: profile.id,
        actorUsername: profile.username,
        actorRole: profile.role,
        teamId: targetTeamId,
        teamName: targetTeamName,
        action: 'LOGIN_GAGAL',
        details: { reason: 'akun_nonaktif' },
      });
      return NextResponse.json(
        { error: 'Akun Anda telah dinonaktifkan. Hubungi pengelola Anda.' },
        { status: 403 }
      );
    }

    if (profile.locked_until) {
      const lockExpiry = new Date(profile.locked_until);
      const now = new Date();
      if (lockExpiry > now) {
        const remainingMinutes = Math.ceil(
          (lockExpiry.getTime() - now.getTime()) / 60000
        );
        return NextResponse.json(
          {
            error: `Akun terkunci sementara karena 5 kali gagal login. Coba lagi dalam ${remainingMinutes} menit.`,
          },
          { status: 429 }
        );
      }
    }

    const { data: authUserData, error: authLookupErr } =
      await admin.auth.admin.getUserById(profile.id);
    if (authLookupErr || !authUserData.user?.email) {
      return NextResponse.json(
        { error: 'Data autentikasi akun tidak ditemukan.' },
        { status: 500 }
      );
    }

    const supabase = await createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: authUserData.user.email,
      password,
    });

    if (signInError) {
      const nextAttempts = (profile.failed_login_attempts ?? 0) + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      const lockedUntil = shouldLock
        ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString()
        : null;

      await admin
        .from('profiles')
        .update({
          failed_login_attempts: shouldLock ? 0 : nextAttempts,
          locked_until: lockedUntil,
        })
        .eq('id', profile.id);

      await recordAuditLog({
        actorId: profile.id,
        actorUsername: profile.username,
        actorRole: profile.role,
        teamId: targetTeamId,
        teamName: targetTeamName,
        action: shouldLock ? 'AKUN_TERKUNCI' : 'LOGIN_GAGAL',
        details: {
          attempts: nextAttempts,
          locked: shouldLock,
        },
      });

      if (shouldLock) {
        return NextResponse.json(
          {
            error: `Terlalu banyak percobaan gagal. Akun dikunci selama ${LOCKOUT_MINUTES} menit.`,
          },
          { status: 429 }
        );
      }

      const sisa = MAX_FAILED_ATTEMPTS - nextAttempts;
      return NextResponse.json(
        {
          error: `Password salah. Sisa ${sisa} percobaan sebelum akun dikunci sementara.`,
        },
        { status: 401 }
      );
    }

    if (
      (profile.failed_login_attempts ?? 0) > 0 ||
      profile.locked_until !== null
    ) {
      await admin
        .from('profiles')
        .update({ failed_login_attempts: 0, locked_until: null })
        .eq('id', profile.id);
    }

    after(async () => {
      await recordAuditLog({
        actorId: profile.id,
        actorUsername: profile.username,
        actorRole: profile.role,
        teamId: targetTeamId,
        teamName: targetTeamName,
        action: 'LOGIN_BERHASIL',
        targetType: 'profile',
        targetId: profile.id,
      });
    });

    const response = NextResponse.json({
      ok: true,
      userId: profile.id,
      mustChangePassword: profile.must_change_password,
      role: profile.role,
    });

    const signedLastActive = await signLastActiveCookie(Date.now());
    response.cookies.set(LAST_ACTIVE_COOKIE, signedLastActive, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24,
    });

    return response;
  } catch (err) {
    console.error('[LOGIN_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan pada server saat login.' },
      { status: 500 }
    );
  }
}
