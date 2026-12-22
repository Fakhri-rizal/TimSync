import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { generateRandomPassword } from '@/lib/password';
import { recordAuditLog } from '@/lib/audit';

const userActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reset_password') }),
  z.object({ action: z.literal('toggle_active'), is_active: z.boolean() }),
]);

async function canManageTarget(
  actor: NonNullable<Awaited<ReturnType<typeof getCurrentUserProfile>>>,
  targetId: string
) {
  const admin = createAdminClient();
  const { data: target } = await admin
    .from('profiles')
    .select('*, team:teams!profiles_team_id_fkey(*)')
    .eq('id', targetId)
    .maybeSingle();

  if (!target) return { allowed: false, target: null, status: 404 };

  if (actor.role === 'admin' && target.role === 'manpro') {
    return { allowed: true, target, status: 200 };
  }

  if (actor.role === 'manpro' && target.role === 'ketua') {
    const team = Array.isArray(target.team) ? target.team[0] : target.team;
    if (team && team.created_by === actor.id) {
      return { allowed: true, target, status: 200 };
    }
  }

  if (
    actor.role === 'ketua' &&
    target.role === 'anggota' &&
    target.team_id === actor.team_id
  ) {
    return { allowed: true, target, status: 200 };
  }

  return { allowed: false, target: null, status: 403 };
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }

    const { id } = await context.params;
    const body = await request.json();
    const parsed = userActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Aksi tidak valid.' },
        { status: 400 }
      );
    }

    const check = await canManageTarget(profile, id);
    if (!check.allowed || !check.target) {
      return NextResponse.json(
        {
          error:
            check.status === 404
              ? 'Akun tidak ditemukan.'
              : 'Anda tidak berwenang mengelola akun ini.',
        },
        { status: check.status }
      );
    }

    const target = check.target;
    const targetTeam = Array.isArray(target.team) ? target.team[0] : target.team;
    const admin = createAdminClient();

    if (parsed.data.action === 'reset_password') {
      const newPassword = generateRandomPassword(12);
      const { error: authErr } = await admin.auth.admin.updateUserById(
        target.id,
        { password: newPassword }
      );

      if (authErr) {
        return NextResponse.json(
          { error: 'Gagal me-reset password.' },
          { status: 500 }
        );
      }

      await admin
        .from('profiles')
        .update({
          must_change_password: true,
          failed_login_attempts: 0,
          locked_until: null,
        })
        .eq('id', target.id);

      await recordAuditLog({
        actorId: profile.id,
        actorUsername: profile.username,
        actorRole: profile.role,
        teamId: target.team_id,
        teamName: targetTeam?.name ?? null,
        action: 'RESET_PASSWORD',
        targetType: 'profile',
        targetId: target.id,
        details: { target_username: target.username, target_role: target.role },
      });

      return NextResponse.json({
        ok: true,
        newPassword,
        username: target.username,
        teamCode: targetTeam?.code ?? null,
      });
    }

    const nextActive = parsed.data.is_active;
    const { error: banErr } = await admin.auth.admin.updateUserById(target.id, {
      ban_duration: nextActive ? 'none' : '876000h',
    });

    if (banErr) {
      return NextResponse.json(
        { error: 'Gagal memperbarui status sesi akun.' },
        { status: 500 }
      );
    }

    const { data: updated, error: updateErr } = await admin
      .from('profiles')
      .update({ is_active: nextActive })
      .eq('id', target.id)
      .select('*, team:teams!profiles_team_id_fkey(*)')
      .single();

    if (updateErr || !updated) {
      return NextResponse.json(
        { error: 'Gagal memperbarui status akun.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: target.team_id,
      teamName: targetTeam?.name ?? null,
      action: nextActive ? 'AKTIFKAN_AKUN' : 'NONAKTIF_AKUN',
      targetType: 'profile',
      targetId: target.id,
      details: { target_username: target.username, target_role: target.role },
    });

    return NextResponse.json({ user: updated });
  } catch (err) {
    console.error('[USER_PATCH_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
