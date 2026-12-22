import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  ClipboardList,
  FolderKanban,
  History,
  Users,
  UserCircle,
} from 'lucide-react';
import { getCurrentUserProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { AppShell } from '@/components/AppShell';
import { WelcomeToast } from '@/components/WelcomeToast';
import { ROLE_LABELS } from '@/types/database';

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/login');
  }
  const params = await searchParams;
  const showWelcome = params.welcome === '1';

  const admin = createAdminClient();
  let teamCount = 0;
  let managedUserCount = 0;

  if (profile.role === 'admin') {
    const { count } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'manpro');
    managedUserCount = count ?? 0;
  } else if (profile.role === 'manpro') {
    const { data: teams } = await admin
      .from('teams')
      .select('id')
      .eq('created_by', profile.id);
    teamCount = teams?.length ?? 0;
    const teamIds = (teams ?? []).map((t) => t.id);
    if (teamIds.length > 0) {
      const { count } = await admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .in('team_id', teamIds)
        .eq('role', 'ketua');
      managedUserCount = count ?? 0;
    }
  } else if (profile.role === 'ketua' && profile.team_id) {
    const { count } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('team_id', profile.team_id)
      .eq('role', 'anggota');
    managedUserCount = count ?? 0;
  }

  return (
    <AppShell profile={profile}>
      <div className="space-y-6">
        <WelcomeToast fullName={profile.full_name} show={showWelcome} />
        <div className="rounded-[10px] border border-[#E5E7EB] bg-white p-6">
          <p className="text-xs font-medium uppercase tracking-wider text-[#6B7280]">
            Dasbor {ROLE_LABELS[profile.role]}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-[#1F2933]">
            Halo, {profile.full_name}
          </h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            {profile.team
              ? `Anda tergabung di tim ${profile.team.name} (Kode: ${profile.team.code}).`
              : 'Anda masuk sebagai pengelola sistem TimSync.'}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {profile.role !== 'admin' && (
            <div className="flex flex-col justify-between rounded-[10px] border border-[#E5E7EB] bg-white p-5">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium text-[#6B7280]">
                  <ClipboardList className="h-4 w-4 text-[#1E3A5F]" />
                  <span>Papan & Daftar Tugas</span>
                </div>
                <p className="mt-3 text-sm text-[#4B5563]">
                  Pantau progres pekerjaan, status review, serta tenggat waktu
                  tugas tim Anda.
                </p>
              </div>
              <Link
                href="/tugas"
                className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[#1E3A5F] hover:underline"
              >
                <span>Buka Tugas</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}

          {profile.role === 'manpro' && (
            <div className="flex flex-col justify-between rounded-[10px] border border-[#E5E7EB] bg-white p-5">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium text-[#6B7280]">
                  <FolderKanban className="h-4 w-4 text-[#1E3A5F]" />
                  <span>Total Tim Dikelola</span>
                </div>
                <p className="mt-3 text-3xl font-bold text-[#1F2933]">
                  {teamCount}
                </p>
              </div>
              <Link
                href="/tim"
                className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[#1E3A5F] hover:underline"
              >
                <span>Kelola Tim</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}

          {profile.role !== 'anggota' && (
            <div className="flex flex-col justify-between rounded-[10px] border border-[#E5E7EB] bg-white p-5">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium text-[#6B7280]">
                  <Users className="h-4 w-4 text-[#1E3A5F]" />
                  <span>
                    {profile.role === 'admin'
                      ? 'Total Akun Manpro'
                      : profile.role === 'manpro'
                        ? 'Total Ketua Tim'
                        : 'Total Anggota Tim'}
                  </span>
                </div>
                <p className="mt-3 text-3xl font-bold text-[#1F2933]">
                  {managedUserCount}
                </p>
              </div>
              <Link
                href="/anggota"
                className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[#1E3A5F] hover:underline"
              >
                <span>
                  {profile.role === 'admin'
                    ? 'Kelola Manpro'
                    : profile.role === 'manpro'
                      ? 'Kelola Ketua'
                      : 'Kelola Anggota'}
                </span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}

          {profile.role === 'admin' && (
            <div className="flex flex-col justify-between rounded-[10px] border border-[#E5E7EB] bg-white p-5">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium text-[#6B7280]">
                  <History className="h-4 w-4 text-[#1E3A5F]" />
                  <span>Riwayat Aktivitas</span>
                </div>
                <p className="mt-3 text-sm text-[#4B5563]">
                  Pantau seluruh aktivitas login, perubahan tugas, dan akun,
                  serta ekspor laporan CSV.
                </p>
              </div>
              <Link
                href="/riwayat"
                className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[#1E3A5F] hover:underline"
              >
                <span>Buka Riwayat</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}

          <div className="flex flex-col justify-between rounded-[10px] border border-[#E5E7EB] bg-white p-5">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-[#6B7280]">
                <UserCircle className="h-4 w-4 text-[#1E3A5F]" />
                <span>Profil & Keamanan</span>
              </div>
              <p className="mt-3 text-sm text-[#4B5563]">
                Perbarui username, nama lengkap, email notifikasi, atau ganti
                password Anda kapan saja.
              </p>
            </div>
            <Link
              href="/profil"
              className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[#1E3A5F] hover:underline"
            >
              <span>Buka Profil</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
