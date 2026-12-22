'use client';

import React, { useState } from 'react';
import { Copy, Check, KeyRound, Power, UserPlus } from 'lucide-react';
import { ROLE_LABELS, type Profile, type Team, type UserRole } from '@/types/database';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/ToastProvider';

interface UsersClientProps {
  actorRole: UserRole;
  initialUsers: Profile[];
  teams: Team[];
}

interface OneTimeCredential {
  username: string;
  password: string;
  teamCode?: string | null;
  actionLabel: string;
}

export function UsersClient({
  actorRole,
  initialUsers,
  teams,
}: UsersClientProps) {
  const { showToast } = useToast();
  const [users, setUsers] = useState<Profile[]>(initialUsers);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [teamId, setTeamId] = useState(teams[0]?.id ?? '');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [credential, setCredential] = useState<OneTimeCredential | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    user: Profile;
    type: 'reset_password' | 'toggle_active';
  } | null>(null);
  const [processingAction, setProcessingAction] = useState(false);

  const targetRoleLabel =
    actorRole === 'admin'
      ? 'Manajer Proyek (Manpro)'
      : actorRole === 'manpro'
        ? 'Ketua Tim'
        : 'Anggota Tim';

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setErrorMsg('');
    setCredential(null);
    setCreating(true);
    const toastId = showToast('loading', 'Membuat akun baru...');

    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          full_name: fullName.trim(),
          team_id: actorRole === 'manpro' ? teamId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal membuat akun.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return;
      }
      setUsers((prev) => [data.user, ...prev]);
      setUsername('');
      setFullName('');
      setCredential({
        username: data.user.username,
        password: data.initialPassword,
        teamCode: data.teamCode,
        actionLabel: 'Akun Baru Dibuat',
      });
      showToast('success', `Akun @${data.user.username} berhasil dibuat.`, toastId);
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirmAction() {
    if (!confirmAction || processingAction) return;
    setErrorMsg('');
    setCredential(null);
    setProcessingAction(true);

    const { user, type } = confirmAction;
    const toastId = showToast(
      'loading',
      type === 'reset_password'
        ? `Me-reset password @${user.username}...`
        : `Memperbarui status @${user.username}...`
    );

    try {
      const payload =
        type === 'reset_password'
          ? { action: 'reset_password' }
          : { action: 'toggle_active', is_active: !user.is_active };

      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal memproses aksi.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return;
      }

      if (type === 'reset_password') {
        setCredential({
          username: data.username,
          password: data.newPassword,
          teamCode: data.teamCode,
          actionLabel: 'Password Berhasil Di-reset',
        });
        showToast('success', `Password @${user.username} berhasil di-reset.`, toastId);
      } else {
        setUsers((prev) =>
          prev.map((u) => (u.id === user.id ? data.user : u))
        );
        showToast(
          'success',
          `Akun @${user.username} ${!user.is_active ? 'diaktifkan' : 'dinonaktifkan'}.`,
          toastId
        );
      }

      setConfirmAction(null);
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
    } finally {
      setProcessingAction(false);
    }
  }

  async function copyPassword(pwd: string) {
    await navigator.clipboard.writeText(pwd);
    setCopiedPwd(true);
    showToast('success', 'Password awal disalin ke papan klip.');
    setTimeout(() => setCopiedPwd(false), 2000);
  }

  const activeTeams = teams.filter((t) => t.is_active);
  const canCreateManproKetua =
    actorRole !== 'manpro' || activeTeams.length > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1F2933]">
          Kelola {targetRoleLabel}
        </h1>
        <p className="mt-1 text-sm text-[#6B7280]">
          Buat akun baru dengan password awal acak (ditampilkan satu kali),
          reset password, atau nonaktifkan akun.
        </p>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {errorMsg}
        </div>
      )}

      {credential && (
        <div
          role="status"
          className="rounded-[10px] border border-amber-300 bg-amber-50 p-5"
        >
          <p className="text-sm font-bold text-amber-900">
            {credential.actionLabel} — Simpan Password Ini!
          </p>
          <p className="mt-1 text-xs text-amber-800">
            Password ini hanya ditampilkan satu kali. Pengguna wajib menggantinya
            saat login pertama.
          </p>
          <div className="mt-3 grid gap-2 rounded-[10px] border border-amber-200 bg-white p-3.5 text-sm sm:grid-cols-3">
            {credential.teamCode && (
              <div>
                <p className="text-xs text-[#6B7280]">Kode Tim</p>
                <p className="font-mono font-bold text-[#1E3A5F]">
                  {credential.teamCode}
                </p>
              </div>
            )}
            <div>
              <p className="text-xs text-[#6B7280]">Username</p>
              <p className="font-mono font-semibold text-[#1F2933]">
                {credential.username}
              </p>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs text-[#6B7280]">Password Awal</p>
                <p className="font-mono font-bold text-[#1F2933]">
                  {credential.password}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyPassword(credential.password)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-[8px] border border-[#E5E7EB] px-3 text-xs font-medium text-[#1F2933] hover:bg-gray-50"
              >
                {copiedPwd ? (
                  <Check className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span>{copiedPwd ? 'Disalin' : 'Salin'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="rounded-[10px] border border-[#E5E7EB] bg-white p-5"
      >
        <h2 className="text-base font-semibold text-[#1F2933]">
          Tambah {targetRoleLabel}
        </h2>

        {!canCreateManproKetua ? (
          <p className="mt-3 text-sm text-amber-700">
            Anda belum memiliki tim aktif. Buat tim terlebih dahulu di halaman
            Kelola Tim.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {actorRole === 'manpro' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#4B5563]">
                  Tim
                </label>
                <select
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  required
                  className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#1E3A5F]"
                >
                  {activeTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[#4B5563]">
                Nama Lengkap
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#4B5563]">
                Username
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Contoh: budi.santoso"
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={creating}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                <span>{creating ? 'Membuat...' : 'Buat Akun'}</span>
              </button>
            </div>
          </div>
        )}
      </form>

      {users.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[#E5E7EB] bg-white p-8 text-center text-sm text-[#6B7280]">
          Belum ada akun yang dikelola.
        </div>
      ) : (
        <div className="space-y-3">
          {users.map((u) => {
            const canManageThisUser =
              (actorRole === 'admin' && u.role === 'manpro') ||
              (actorRole === 'manpro' && u.role === 'ketua') ||
              (actorRole === 'ketua' && u.role === 'anggota');

            return (
              <div
                key={u.id}
                className="flex flex-col justify-between gap-4 rounded-[10px] border border-[#E5E7EB] bg-white p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-[#1F2933]">
                      {u.full_name}
                    </p>
                    <span className="rounded-full bg-[#FAFAF8] px-2.5 py-0.5 text-xs font-medium text-[#1E3A5F] border border-[#E5E7EB]">
                      {ROLE_LABELS[u.role]}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        u.is_active
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {u.is_active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[#6B7280]">
                    @{u.username}
                    {u.team ? ` • Tim: ${u.team.name} (${u.team.code})` : ''}
                  </p>
                </div>

                {canManageThisUser && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({ user: u, type: 'reset_password' })
                      }
                      className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm font-medium text-[#1F2933] hover:bg-gray-50"
                    >
                      <KeyRound className="h-4 w-4" />
                      <span>Reset Password</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({ user: u, type: 'toggle_active' })
                      }
                      className={`flex min-h-[44px] items-center gap-1.5 rounded-[10px] border px-3.5 text-sm font-medium transition ${
                        u.is_active
                          ? 'border-red-200 text-red-600 hover:bg-red-50'
                          : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                      }`}
                    >
                      <Power className="h-4 w-4" />
                      <span>{u.is_active ? 'Nonaktifkan' : 'Aktifkan'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'reset_password'
            ? `Reset Password @${confirmAction.user.username}?`
            : confirmAction?.user.is_active
              ? `Nonaktifkan Akun @${confirmAction.user.username}?`
              : `Aktifkan Akun @${confirmAction?.user.username}?`
        }
        description={
          confirmAction?.type === 'reset_password'
            ? 'Password baru acak akan dibuat dan pengguna wajib menggantinya saat login berikutnya.'
            : confirmAction?.user.is_active
              ? 'Sesi pengguna ini akan langsung diputus dan tidak dapat login sampai diaktifkan kembali.'
              : 'Pengguna ini akan dapat kembali masuk ke TimSync.'
        }
        confirmLabel={
          confirmAction?.type === 'reset_password'
            ? 'Ya, Reset Password'
            : confirmAction?.user.is_active
              ? 'Ya, Nonaktifkan'
              : 'Ya, Aktifkan'
        }
        destructive={
          confirmAction?.type === 'toggle_active' &&
          Boolean(confirmAction.user.is_active)
        }
        loading={processingAction}
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
