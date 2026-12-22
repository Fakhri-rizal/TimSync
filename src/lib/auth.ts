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

/**
 * Mengambil profil pengguna yang sedang login beserta data timnya.
 * Menggunakan React.cache() per-request agar tidak terjadi query ganda dalam satu render.
 */
export const getCurrentUserProfile = cache(async (): Promise<Profile | null> => {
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

export function hasRole(profile: Profile | null, roles: UserRole[]): boolean {
  if (!profile) return false;
  return roles.includes(profile.role);
}
