import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { generateTeamCode } from '@/lib/password';
import { recordAuditLog } from '@/lib/audit';

const createTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama tim minimal 2 karakter')
    .max(60, 'Nama tim maksimal 60 karakter'),
});

export async function GET() {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const admin = createAdminClient();
    let query = admin
      .from('teams')
      .select('*')
      .order('created_at', { ascending: false });

    if (profile.role === 'manpro') {
      query = query.eq('created_by', profile.id);
    } else if (profile.role === 'ketua' || profile.role === 'anggota') {
      if (!profile.team_id) {
        return NextResponse.json({ teams: [] });
      }
      query = query.eq('id', profile.team_id);
    }

    const { data: teams, error } = await query;
    if (error) {
      return NextResponse.json(
        { error: 'Gagal memuat daftar tim.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ teams: teams ?? [] });
  } catch (err) {
    console.error('[TEAMS_GET_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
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
    if (profile.role !== 'manpro') {
      return NextResponse.json(
        { error: 'Hanya Manpro yang dapat membuat tim.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = createTeamSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    let createdTeam = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateTeamCode(6);
      const { data, error } = await admin
        .from('teams')
        .insert({
          name: parsed.data.name,
          code,
          created_by: profile.id,
          is_active: true,
        })
        .select('*')
        .single();

      if (!error && data) {
        createdTeam = data;
        break;
      }
      if (error?.code !== '23505') {
        return NextResponse.json(
          { error: 'Gagal membuat tim.' },
          { status: 500 }
        );
      }
    }

    if (!createdTeam) {
      return NextResponse.json(
        { error: 'Gagal menghasilkan kode tim unik. Coba lagi.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: createdTeam.id,
      teamName: createdTeam.name,
      action: 'BUAT_TIM',
      targetType: 'team',
      targetId: createdTeam.id,
      details: { code: createdTeam.code, name: createdTeam.name },
    });

    return NextResponse.json({ team: createdTeam }, { status: 201 });
  } catch (err) {
    console.error('[TEAMS_POST_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
