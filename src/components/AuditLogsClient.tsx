'use client';

import React, { useState } from 'react';
import { Download, Filter, History, Loader2 } from 'lucide-react';
import type { AuditLog, Team } from '@/types/database';
import { useToast } from '@/components/ToastProvider';

interface AuditLogsClientProps {
  initialLogs: AuditLog[];
  teams: Pick<Team, 'id' | 'name' | 'code'>[];
}

const ACTION_OPTIONS = [
  'LOGIN_BERHASIL',
  'LOGIN_GAGAL',
  'AKUN_TERKUNCI',
  'LOGOUT',
  'GANTI_PASSWORD',
  'GANTI_PROFIL',
  'BUAT_TIM',
  'UBAH_TIM',
  'NONAKTIF_TIM',
  'AKTIFKAN_TIM',
  'BUAT_AKUN',
  'RESET_PASSWORD',
  'NONAKTIF_AKUN',
  'AKTIFKAN_AKUN',
  'BUAT_TUGAS',
  'UBAH_TUGAS',
  'HAPUS_TUGAS',
  'UBAH_STATUS_TUGAS',
  'TANDAI_TERKENDALA',
  'HAPUS_TERKENDALA',
  'UNGGAH_BUKTI',
  'SETUJUI_TUGAS',
  'KEMBALIKAN_TUGAS',
  'TAMBAH_NOTE',
  'SEED_ADMIN',
];

export function AuditLogsClient({ initialLogs, teams }: AuditLogsClientProps) {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<AuditLog[]>(initialLogs);
  const [actionFilter, setActionFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(false);

  function buildQueryParams(format?: 'csv') {
    const params = new URLSearchParams();
    if (actionFilter) params.set('action', actionFilter);
    if (teamFilter) params.set('teamId', teamFilter);
    if (actorFilter.trim()) params.set('actor', actorFilter.trim());
    if (dateFrom) params.set('from', dateFrom);
    if (dateTo) params.set('to', dateTo);
    if (format) params.set('format', format);
    return params.toString();
  }

  async function handleFilter(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    const toastId = showToast('loading', 'Memuat riwayat aktivitas...');
    try {
      const qs = buildQueryParams();
      const res = await fetch(`/api/audit-logs${qs ? `?${qs}` : ''}`);
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Gagal memuat riwayat.', toastId);
        return;
      }
      setLogs(data.logs ?? []);
      showToast('success', `Menampilkan ${data.logs?.length ?? 0} catatan riwayat.`, toastId);
    } catch {
      showToast('error', 'Gagal terhubung ke server.', toastId);
    } finally {
      setLoading(false);
    }
  }

  function handleExportCsv() {
    const qs = buildQueryParams('csv');
    window.location.href = `/api/audit-logs?${qs}`;
    showToast('success', 'Mengunduh file CSV riwayat...');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[#1F2933]">
            <History className="h-6 w-6 text-[#1E3A5F]" />
            <span>Riwayat Aktivitas</span>
          </h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            Catatan seluruh aksi pengguna (append-only, tidak dapat diubah atau
            dihapus).
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 text-sm font-semibold text-white transition hover:bg-[#162C49]"
        >
          <Download className="h-4 w-4" />
          <span>Ekspor CSV</span>
        </button>
      </div>

      <form
        onSubmit={handleFilter}
        className="grid gap-3 rounded-[10px] border border-[#E5E7EB] bg-white p-4 sm:grid-cols-2 lg:grid-cols-6"
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-[#4B5563]">
            Aksi
          </label>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#1E3A5F]"
          >
            <option value="">Semua Aksi</option>
            {ACTION_OPTIONS.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#4B5563]">
            Tim
          </label>
          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#1E3A5F]"
          >
            <option value="">Semua Tim</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#4B5563]">
            Pelaku (Username)
          </label>
          <input
            type="text"
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            placeholder="Cari username..."
            className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#4B5563]">
            Dari Tanggal
          </label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#4B5563]">
            Sampai Tanggal
          </label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </div>

        <div className="flex items-end">
          <button
            type="submit"
            disabled={loading}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] border border-[#1E3A5F] bg-white px-4 text-sm font-semibold text-[#1E3A5F] transition hover:bg-[#FAFAF8] disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Filter className="h-4 w-4" />
            )}
            <span>Terapkan</span>
          </button>
        </div>
      </form>

      {logs.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[#E5E7EB] bg-white p-10 text-center text-sm text-[#6B7280]">
          Belum ada catatan riwayat yang sesuai dengan filter.
        </div>
      ) : (
        <div className="space-y-2.5">
          {logs.map((log) => (
            <div
              key={log.id}
              className="rounded-[10px] border border-[#E5E7EB] bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#1E3A5F]/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#1E3A5F]">
                    {log.action}
                  </span>
                  <span className="text-sm font-semibold text-[#1F2933]">
                    @{log.actor_username}
                  </span>
                  <span className="rounded-full border border-[#E5E7EB] bg-[#FAFAF8] px-2 py-0.5 text-xs text-[#4B5563]">
                    {log.actor_role}
                  </span>
                  {log.team_name && (
                    <span className="text-xs text-[#6B7280]">
                      • Tim: {log.team_name}
                    </span>
                  )}
                </div>
                <span className="text-xs text-[#6B7280]">
                  {new Intl.DateTimeFormat('id-ID', {
                    dateStyle: 'medium',
                    timeStyle: 'medium',
                    timeZone: 'Asia/Jakarta',
                  }).format(new Date(log.created_at))}{' '}
                  WIB
                </span>
              </div>
              {log.details && Object.keys(log.details).length > 0 && (
                <p className="mt-2 break-all font-mono text-xs text-[#4B5563]">
                  {JSON.stringify(log.details)}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
