import { cache } from 'react';
import { randomBytes } from 'crypto';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Profile, UserRole } from '@/types/database';

export const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,30}$/;

/**
 * Membuat alamat email internal acak yang unik per user untuk Supabase Auth.
 * Email notifikasi asli disimpan terpisah di kolom profiles.notification_email.
 */
export function generateRandomInternalEmail(): string {
  const id = randomBytes(12).toString('hex');
  return `usr_${id}@internal.timsync.local`;
}

const fetchProfileUncached = cache(async (): Promise<Profile | null> => {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) return null;

    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('*, team:teams!profiles_team_id_fkey(*)')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !profile) return null;
    if (!profile.is_active) return null;
    if (profile.team_id && profile.team && !profile.team.is_active) {
      return null;
    }

    return profile as Profile;
  } catch {
    return null;
  }
});

/**
 * Mengambil profil pengguna yang sedang login beserta data timnya.
 * Secara default menolak akun yang belum mengganti password awal (must_change_password = true).
 */
export async function getCurrentUserProfile(options?: {
  allowMustChangePassword?: boolean;
}): Promise<Profile | null> {
  const profile = await fetchProfileUncached();
  if (!profile) return null;
  if (!options?.allowMustChangePassword && profile.must_change_password) {
    return null;
  }
  return profile;
}

export function hasRole(profile: Profile | null, roles: UserRole[]): boolean {
  if (!profile) return false;
  return roles.includes(profile.role);
}
