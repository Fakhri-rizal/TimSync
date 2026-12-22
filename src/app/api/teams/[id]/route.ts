import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';

const updateTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama tim minimal 2 karakter')
    .max(60, 'Nama tim maksimal 60 karakter')
    .optional(),
  is_active: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 });
    }
    if (profile.role !== 'manpro') {
      return NextResponse.json(
        { error: 'Hanya Manpro yang dapat mengubah tim.' },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateTeamSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: team } = await admin
      .from('teams')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!team || team.created_by !== profile.id) {
      return NextResponse.json(
        { error: 'Tim tidak ditemukan atau bukan milik Anda.' },
        { status: 404 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) updates.name = parsed.data.name;
    if (parsed.data.is_active !== undefined)
      updates.is_active = parsed.data.is_active;

    const { data: updated, error } = await admin
      .from('teams')
      .update(updates)
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      return NextResponse.json(
        { error: 'Gagal memperbarui tim.' },
        { status: 500 }
      );
    }

    await recordAuditLog({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      teamId: updated.id,
      teamName: updated.name,
      action:
        parsed.data.is_active === false
          ? 'NONAKTIF_TIM'
          : parsed.data.is_active === true
            ? 'AKTIFKAN_TIM'
            : 'UBAH_TIM',
      targetType: 'team',
      targetId: updated.id,
      details: updates,
    });

    return NextResponse.json({ team: updated });
  } catch (err) {
    console.error('[TEAM_PATCH_ERROR]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server.' },
      { status: 500 }
    );
  }
}
