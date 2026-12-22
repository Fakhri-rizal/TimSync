import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  generateRandomInternalEmail,
  getCurrentUserProfile,
  USERNAME_REGEX,
} from '@/lib/auth';
import { generateRandomPassword } from '@/lib/password';
import { recordAuditLog } from '@/lib/audit';
import type { UserRole } from '@/types/database';

const createUserSchema = z.object({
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
  team_id: z.string().uuid().optional().nullable(),
});

const CREATABLE_ROLE_BY_ACTOR: Record<UserRole, UserRole | null> = {
  admin: 'manpro',
  manpro: 'ketua',
  ketua: 'anggota',
  anggota: null,
};

export async function GET() {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const admin = createAdminClient();

    if (profile.role === 'admin') {
      const { data, error } = await admin
        .from('profiles')
        .select('*, team:teams!profiles_team_id_fkey(*)')
        .eq('role', 'manpro')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return NextResponse.json({ users: data ?? [] });
    }

    if (profile.role === 'manpro') {
      const { data: myTeams } = await admin
        .from('teams')
        .select('id')
        .eq('created_by', profile.id);
      const teamIds = (myTeams ?? []).map((t) => t.id);
      if (teamIds.length === 0) {
        return NextResponse.json({ users: [] });
      }
      const { data, error } = await admin
        .from('profiles')
        .select('*, team:teams!profiles_team_id_fkey(*)')
        .in('team_id', teamIds)
        .in('role', ['ketua', 'anggota'])
        .order('created_at', { ascending: false });
      if (error) throw error;
      return NextResponse.json({ users: data ?? [] });
    }

    if (profile.role === 'ketua') {
      if (!profile.team_id) return NextResponse.json({ users: [] });
      const { data, error } = await admin
        .from('profiles')
        .select('*, team:teams!profiles_team_id_fkey(*)')
        .eq('team_id', profile.team_id)
        .eq('role', 'anggota')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return NextResponse.json({ users: data ?? [] });
    }

    return NextResponse.json(
      { error: 'Anda tidak memiliki akses ke daftar akun.' },
      { status: 403 }
    );
  } catch (err) {
    console.error('[USERS_GET_ERROR]', err);
    return NextResponse.json(
      { error: 'Gagal memuat daftar akun.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const targetRole = CREATABLE_ROLE_BY_ACTOR[profile.role];
    if (!targetRole) {
      return NextResponse.json(
        { error: 'Peran Anda tidak diizinkan membuat akun.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const cleanUsername = parsed.data.username.toLowerCase();
    const admin = createAdminClient();

    let resolvedTeamId: string | null = null;
    let resolvedTeamCode: string | null = null;
    let resolvedTeamName: string | null = null;

    if (targetRole === 'ketua') {
      if (!parsed.data.team_id) {
        return NextResponse.json(
          { error: 'Pilih tim untuk Ketua Tim.' },
          { status: 400 }
        );
      }
      const { data: team } = await admin
        .from('teams')
        .select('*')
        .eq('id', parsed.data.team_id)
        .eq('created_by', profile.id)
        .maybeSingle();

      if (!team) {
        return NextResponse.json(
          { error: 'Tim tidak ditemukan atau bukan milik Anda.' },
          { status: 404 }
        );
      }
      if (!team.is_active) {
        return NextResponse.json(
          { error: 'Tim sedang nonaktif.' },
          { status: 400 }
        );
      }
      resolvedTeamId = team.id;
      resolvedTeamCode = team.code;
      resolvedTeamName = team.name;
    } else if (targetRole === 'anggota') {
      if (!profile.team_id || !profile.team) {
        return NextResponse.json(
          { error: 'Tim Anda tidak valid.' },
          { status: 400 }
        );
      }
      resolvedTeamId = profile.team_id;
      resolvedTeamCode = profile.team.code;
      resolvedTeamName = profile.team.name;
    }

    const dupQuery = admin
      .from('profiles')
      .select('id')
      .ilike('username', cleanUsername);

    const { data: duplicate } = resolvedTeamId
      ? await dupQuery.eq('team_id', resolvedTeamId).maybeSingle()
      : await dupQuery.is('team_id', null).maybeSingle();

    if (duplicate) {
      return NextResponse.json(
        {
          error: resolvedTeamId
            ? 'Username sudah digunakan di tim ini.'
            : 'Username sudah digunakan.',
        },
        { status: 409 }
      );
    }

    const initialPassword = generateRandomPassword(12);
    const internalEmail = generateRandomInternalEmail();

    const { data: authData, error: authError } =
      await admin.auth.admin.createUser({
        email: internalEmail,
        password: initialPassword,
        email_confirm: true,
      });

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Gagal membuat akun autentikasi.' },
        { status: 500 }
      );
    }

    const { data: createdProfile, error: profileError } = await admin
      .from('profiles')
      .insert({
        id: authData.user.id,
        username: cleanUsername,
        full_name: parsed.data.full_name,
        role: targetRole,
        team_id: resolvedTeamId,
        created_by: profile.id,
        must_change_password: true,
        is_active: true,
      })
      .select('*, team:teams!profiles_team_id_fkey(*)')
      .single();

    if (profileError || !createdProfile) {
      await admin.auth.admin.deleteUser(authData.user.id);
      return NextResponse.json(
        { error: 'Gagal menyimpan profil pengguna.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: resolvedTeamId,
      teamName: resolvedTeamName,
      action: 'BUAT_AKUN',
      targetType: 'profile',
      targetId: createdProfile.id,
      details: {
        created_username: cleanUsername,
        created_role: targetRole,
      },
    });

    return NextResponse.json(
      {
        user: createdProfile,
        initialPassword,
        teamCode: resolvedTeamCode,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[USERS_POST_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
