'use client';

import React, { useState } from 'react';
import { Copy, Check, Plus, Pencil, Power } from 'lucide-react';
import type { Team } from '@/types/database';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/ToastProvider';

interface TeamsClientProps {
  initialTeams: Team[];
}

export function TeamsClient({ initialTeams }: TeamsClientProps) {
  const { showToast } = useToast();
  const [teams, setTeams] = useState<Team[]>(initialTeams);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState<Team | null>(null);
  const [toggling, setToggling] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setErrorMsg('');
    setSuccessMsg('');
    setCreating(true);
    const toastId = showToast('loading', 'Membuat tim baru...');

    try {
      const res = await fetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal membuat tim.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return;
      }
      setTeams((prev) => [data.team, ...prev]);
      setName('');
      const okText = `Tim "${data.team.name}" berhasil dibuat dengan kode ${data.team.code}.`;
      setSuccessMsg(okText);
      showToast('success', okText, toastId);
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveEdit(teamId: string) {
    if (savingEdit) return;
    setErrorMsg('');
    setSuccessMsg('');
    setSavingEdit(true);
    const toastId = showToast('loading', 'Menyimpan nama tim...');
    try {
      const res = await fetch(`/api/teams/${teamId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal mengubah nama tim.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return;
      }
      setTeams((prev) => prev.map((t) => (t.id === teamId ? data.team : t)));
      setEditingId(null);
      setSuccessMsg('Nama tim berhasil diperbarui.');
      showToast('success', 'Nama tim berhasil diperbarui.', toastId);
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleToggleActive() {
    if (!confirmTarget || toggling) return;
    setErrorMsg('');
    setSuccessMsg('');
    setToggling(true);
    const toastId = showToast('loading', 'Memperbarui status tim...');

    try {
      const nextActive = !confirmTarget.is_active;
      const res = await fetch(`/api/teams/${confirmTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: nextActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal mengubah status tim.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return;
      }
      setTeams((prev) =>
        prev.map((t) => (t.id === confirmTarget.id ? data.team : t))
      );
      const okText = `Tim "${confirmTarget.name}" berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`;
      setSuccessMsg(okText);
      showToast('success', okText, toastId);
      setConfirmTarget(null);
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
    } finally {
      setToggling(false);
    }
  }

  async function copyCode(team: Team) {
    await navigator.clipboard.writeText(team.code);
    setCopiedId(team.id);
    showToast('success', `Kode tim ${team.code} disalin ke papan klip.`);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1F2933]">Kelola Tim</h1>
        <p className="mt-1 text-sm text-[#6B7280]">
          Buat tim baru untuk menghasilkan kode tim otomatis yang digunakan
          Ketua dan Anggota saat login.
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

      {successMsg && (
        <div
          role="status"
          className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {successMsg}
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="rounded-[10px] border border-[#E5E7EB] bg-white p-5"
      >
        <h2 className="text-base font-semibold text-[#1F2933]">
          Buat Tim Baru
        </h2>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            required
            minLength={2}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nama tim (mis. Tim Produk A)"
            className="min-h-[44px] flex-1 rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm outline-none focus:border-[#1E3A5F]"
          />
          <button
            type="submit"
            disabled={creating}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{creating ? 'Membuat...' : 'Buat Tim'}</span>
          </button>
        </div>
      </form>

      {teams.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[#E5E7EB] bg-white p-8 text-center text-sm text-[#6B7280]">
          Belum ada tim. Buat tim pertama Anda menggunakan formulir di atas.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {teams.map((team) => (
            <div
              key={team.id}
              className="flex flex-col justify-between rounded-[10px] border border-[#E5E7EB] bg-white p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  {editingId === team.id ? (
                    <div className="flex w-full flex-col gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3 py-2 text-sm outline-none focus:border-[#1E3A5F]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={savingEdit}
                          onClick={() => handleSaveEdit(team.id)}
                          className="min-h-[44px] rounded-[10px] bg-[#1E3A5F] px-4 text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-50"
                        >
                          {savingEdit ? 'Menyimpan...' : 'Simpan'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[44px] rounded-[10px] border border-[#E5E7EB] px-4 text-sm font-medium text-[#4B5563] hover:bg-gray-50"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h3 className="text-base font-semibold text-[#1F2933]">
                        {team.name}
                      </h3>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
                          team.is_active
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {team.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] px-3 py-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">
                      Kode Tim
                    </p>
                    <p className="font-mono text-base font-bold tracking-widest text-[#1E3A5F]">
                      {team.code}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyCode(team)}
                    aria-label={`Salin kode tim ${team.code}`}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[8px] border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#1F2933] hover:bg-gray-50"
                  >
                    {copiedId === team.id ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-600" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        <span>Salin</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {editingId !== team.id && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(team.id);
                      setEditName(team.name);
                    }}
                    className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm font-medium text-[#1F2933] hover:bg-gray-50"
                  >
                    <Pencil className="h-4 w-4" />
                    <span>Ubah Nama</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmTarget(team)}
                    className={`flex min-h-[44px] items-center gap-1.5 rounded-[10px] border px-3.5 text-sm font-medium transition ${
                      team.is_active
                        ? 'border-red-200 text-red-600 hover:bg-red-50'
                        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    <Power className="h-4 w-4" />
                    <span>{team.is_active ? 'Nonaktifkan' : 'Aktifkan'}</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.is_active ? 'Nonaktifkan Tim?' : 'Aktifkan Kembali Tim?'
        }
        description={
          confirmTarget?.is_active
            ? `Ketua dan Anggota di tim "${confirmTarget?.name}" tidak akan bisa masuk atau mengakses data selama tim dinonaktifkan.`
            : `Tim "${confirmTarget?.name}" akan diaktifkan kembali sehingga anggotanya dapat login.`
        }
        confirmLabel={
          confirmTarget?.is_active ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan'
        }
        destructive={Boolean(confirmTarget?.is_active)}
        loading={toggling}
        onConfirm={handleToggleActive}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
