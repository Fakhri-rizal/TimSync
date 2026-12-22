import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';

export async function POST() {
  try {
    const profile = await getCurrentUserProfile({
      allowMustChangePassword: true,
    });
    const supabase = await createClient();
    await supabase.auth.signOut();

    if (profile) {
      await recordAuditLog({
        actorId: profile.id,
        actorUsername: profile.username,
        actorRole: profile.role,
        teamId: profile.team_id,
        teamName: profile.team?.name ?? null,
        action: 'LOGOUT',
        targetType: 'profile',
        targetId: profile.id,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[LOGOUT_ERROR]', err);
    return NextResponse.json(
      { error: 'Gagal keluar dari sesi.' },
      { status: 500 }
    );
  }
}
