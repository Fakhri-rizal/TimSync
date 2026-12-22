'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient as createBrowserSupabase } from '@/lib/supabase/client';
import {
  LayoutGrid,
  List,
  Plus,
  Calendar,
  Users,
  X,
} from 'lucide-react';
import {
  isAssigneeOverdue,
  TASK_STATUS_LABELS,
  type Profile,
  type Task,
  type TaskPriority,
  type TaskStatus,
  type UserRole,
} from '@/types/database';
import {
  BlockedBadge,
  formatDeadlineWIB,
  OverdueBadge,
  PriorityBadge,
  StatusBadge,
} from '@/components/TaskBadges';
import { useToast } from '@/components/ToastProvider';

interface TasksClientProps {
  role: UserRole;
  currentUserId: string;
  initialTasks: Task[];
  teamMembers: Pick<Profile, 'id' | 'username' | 'full_name'>[];
}

const BOARD_COLUMNS: TaskStatus[] = [
  'belum_dikerjakan',
  'sedang_dikerjakan',
  'menunggu_review',
  'selesai',
];

function getEffectiveTaskStatus(task: Task, memberFilter: string): TaskStatus {
  const list =
    memberFilter !== 'semua'
      ? task.assignees.filter((a) => a.user_id === memberFilter)
      : task.assignees;

  if (list.length === 0) return 'belum_dikerjakan';
  if (list.some((a) => a.status === 'menunggu_review')) return 'menunggu_review';
  if (list.some((a) => a.status === 'sedang_dikerjakan'))
    return 'sedang_dikerjakan';
  if (list.every((a) => a.status === 'selesai')) return 'selesai';
  return 'belum_dikerjakan';
}

export function TasksClient({
  role,
  currentUserId,
  initialTasks,
  teamMembers,
}: TasksClientProps) {
  const { showToast } = useToast();
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [statusFilter, setStatusFilter] = useState<string>('semua');
  const [memberFilter, setMemberFilter] = useState<string>('semua');
  const [deadlineFilter, setDeadlineFilter] = useState<string>('semua');

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('sedang');
  const [deadline, setDeadline] = useState('');
  const [assignAll, setAssignAll] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const refreshTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/tasks');
      if (res.ok) {
        const data = await res.json();
        if (data.tasks) setTasks(data.tasks);
      }
    } catch {
      // Abaikan error sesaat saat sync realtime
    }
  }, []);

  useEffect(() => {
    const supabase = createBrowserSupabase();
    const channel = supabase
      .channel('tasks-board-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks' },
        () => {
          void refreshTasks();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'task_assignees' },
        () => {
          void refreshTasks();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [refreshTasks]);

  const filteredTasks = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );
    const endOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999
    );
    const endOfWeek = new Date(startOfToday.getTime() + 7 * 86400000);

    return tasks.filter((task) => {
      if (
        memberFilter !== 'semua' &&
        !task.assignees.some((a) => a.user_id === memberFilter)
      ) {
        return false;
      }

      const relevantAssignees =
        memberFilter !== 'semua'
          ? task.assignees.filter((a) => a.user_id === memberFilter)
          : task.assignees;

      if (statusFilter === 'terkendala') {
        if (!relevantAssignees.some((a) => a.is_blocked)) return false;
      } else if (statusFilter === 'terlambat') {
        if (
          !relevantAssignees.some((a) =>
            isAssigneeOverdue(task.deadline, a.status)
          )
        ) {
          return false;
        }
      } else if (statusFilter !== 'semua') {
        if (!relevantAssignees.some((a) => a.status === statusFilter)) {
          return false;
        }
      }

      const taskDate = new Date(task.deadline);
      if (deadlineFilter === 'hari_ini') {
        if (taskDate < startOfToday || taskDate > endOfToday) return false;
      } else if (deadlineFilter === 'terlambat') {
        if (
          !relevantAssignees.some((a) =>
            isAssigneeOverdue(task.deadline, a.status)
          )
        ) {
          return false;
        }
      } else if (deadlineFilter === 'minggu_ini') {
        if (taskDate < startOfToday || taskDate > endOfWeek) return false;
      }

      return true;
    });
  }, [tasks, memberFilter, statusFilter, deadlineFilter]);

  function toggleMember(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setErrorMsg('');
    setSuccessMsg('');
    setCreating(true);
    const toastId = showToast('loading', 'Menyimpan tugas baru...');

    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          priority,
          deadline,
          assignAll,
          assigneeIds: assignAll ? [] : selectedIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal membuat tugas.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return;
      }

      setTasks((prev) => [data.task, ...prev]);
      setTitle('');
      setDescription('');
      setPriority('sedang');
      setDeadline('');
      setAssignAll(false);
      setSelectedIds([]);
      setShowCreate(false);
      const okText = `Tugas "${data.task.title}" berhasil dibuat.`;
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

  function renderTaskCard(task: Task) {
    const ownOrAll =
      role === 'anggota'
        ? task.assignees.filter((a) => a.user_id === currentUserId)
        : task.assignees;
    const anyBlocked = ownOrAll.some((a) => a.is_blocked);
    const anyOverdue = ownOrAll.some((a) =>
      isAssigneeOverdue(task.deadline, a.status)
    );

    return (
      <Link
        key={task.id}
        href={`/tugas/${task.id}`}
        className="block rounded-[10px] border border-[#E5E7EB] bg-white p-4 transition hover:border-[#1E3A5F]"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <PriorityBadge priority={task.priority} />
          {anyBlocked && <BlockedBadge />}
          {anyOverdue && <OverdueBadge />}
        </div>

        <h3 className="mt-2.5 text-sm font-semibold text-[#1F2933]">
          {task.title}
        </h3>

        {task.team && role === 'manpro' && (
          <p className="mt-1 text-xs text-[#6B7280]">Tim: {task.team.name}</p>
        )}

        <div className="mt-3 flex items-center gap-1.5 text-xs text-[#6B7280]">
          <Calendar className="h-3.5 w-3.5 shrink-0" />
          <span>{formatDeadlineWIB(task.deadline)}</span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#E5E7EB] pt-2.5">
          {ownOrAll.map((a) => (
            <div key={a.id} className="flex items-center gap-1.5">
              {role !== 'anggota' && (
                <span className="text-xs font-medium text-[#4B5563]">
                  {a.user?.full_name ?? a.user?.username}:
                </span>
              )}
              <StatusBadge status={a.status} />
            </div>
          ))}
        </div>
      </Link>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-[#1F2933]">Daftar Tugas</h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            {role === 'ketua'
              ? 'Kelola tugas tim, pantau progres tiap anggota, dan review hasil kerja.'
              : role === 'manpro'
                ? 'Pantau progres tugas di seluruh tim yang Anda kelola.'
                : 'Lihat tugas Anda, perbarui status pengerjaan, dan unggah bukti.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-[10px] border border-[#E5E7EB] bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 text-sm font-medium transition ${
                viewMode === 'board'
                  ? 'bg-[#1E3A5F] text-white'
                  : 'text-[#4B5563] hover:text-[#1F2933]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
              <span>Papan</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 text-sm font-medium transition ${
                viewMode === 'list'
                  ? 'bg-[#1E3A5F] text-white'
                  : 'text-[#4B5563] hover:text-[#1F2933]'
              }`}
            >
              <List className="h-4 w-4" />
              <span>Daftar</span>
            </button>
          </div>

          {role === 'ketua' && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setShowCreate(true);
              }}
              className="flex min-h-[44px] items-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 text-sm font-semibold text-white transition hover:bg-[#162C49]"
            >
              <Plus className="h-4 w-4" />
              <span>Buat Tugas</span>
            </button>
          )}
        </div>
      </div>

      {successMsg && (
        <div
          role="status"
          className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {successMsg}
        </div>
      )}

      {/* Filter Bar */}
      <div className="grid gap-3 rounded-[10px] border border-[#E5E7EB] bg-white p-4 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#4B5563]">
            Filter Status
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#1E3A5F]"
          >
            <option value="semua">Semua Status</option>
            <option value="belum_dikerjakan">Belum Dikerjakan</option>
            <option value="sedang_dikerjakan">Sedang Dikerjakan</option>
            <option value="menunggu_review">Menunggu Review</option>
            <option value="selesai">Selesai</option>
            <option value="terkendala">Terkendala</option>
            <option value="terlambat">Terlambat</option>
          </select>
        </div>

        {role !== 'anggota' && (
          <div>
            <label className="mb-1 block text-xs font-medium text-[#4B5563]">
              Filter Anggota
            </label>
            <select
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#1E3A5F]"
            >
              <option value="semua">Semua Anggota</option>
              {teamMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} (@{m.username})
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[#4B5563]">
            Filter Deadline
          </label>
          <select
            value={deadlineFilter}
            onChange={(e) => setDeadlineFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#1E3A5F]"
          >
            <option value="semua">Semua Waktu</option>
            <option value="hari_ini">Hari Ini</option>
            <option value="minggu_ini">7 Hari ke Depan</option>
            <option value="terlambat">Melewati Deadline</option>
          </select>
        </div>
      </div>

      {/* Konten Papan atau Daftar */}
      {filteredTasks.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[#E5E7EB] bg-white p-10 text-center text-sm text-[#6B7280]">
          Tidak ada tugas yang sesuai dengan filter saat ini.
        </div>
      ) : viewMode === 'board' ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {BOARD_COLUMNS.map((colStatus) => {
            const colTasks = filteredTasks.filter(
              (t) => getEffectiveTaskStatus(t, memberFilter) === colStatus
            );
            return (
              <div
                key={colStatus}
                className="flex flex-col rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] p-3"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <h2 className="text-sm font-semibold text-[#1F2933]">
                    {TASK_STATUS_LABELS[colStatus]}
                  </h2>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#1E3A5F] border border-[#E5E7EB]">
                    {colTasks.length}
                  </span>
                </div>
                <div className="space-y-3">
                  {colTasks.length === 0 ? (
                    <p className="rounded-[10px] border border-dashed border-[#E5E7EB] bg-white/60 p-4 text-center text-xs text-[#6B7280]">
                      Kosong
                    </p>
                  ) : (
                    colTasks.map(renderTaskCard)
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTasks.map(renderTaskCard)}
        </div>
      )}

      {/* Modal Buat Tugas (Khusus Ketua) */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[10px] border border-[#E5E7EB] bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#1F2933]">
                Buat Tugas Baru
              </h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Tutup"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] text-[#6B7280] hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleCreateTask} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-[#1F2933]">
                  Judul Tugas
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Desain halaman utama"
                  className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-[#1F2933]">
                  Deskripsi
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Detail atau instruksi pengerjaan..."
                  className="w-full rounded-[10px] border border-[#E5E7EB] p-3 text-sm outline-none focus:border-[#1E3A5F]"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-[#1F2933]">
                    Prioritas
                  </label>
                  <select
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as TaskPriority)
                    }
                    className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#1E3A5F]"
                  >
                    <option value="rendah">Rendah</option>
                    <option value="sedang">Sedang</option>
                    <option value="tinggi">Tinggi</option>
                    <option value="mendesak">Mendesak</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-[#1F2933]">
                    Deadline
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3 text-sm outline-none focus:border-[#1E3A5F]"
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-sm font-medium text-[#1F2933]">
                    <Users className="h-4 w-4 text-[#1E3A5F]" />
                    <span>Penerima Tugas</span>
                  </label>
                  <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[#1E3A5F]">
                    <input
                      type="checkbox"
                      checked={assignAll}
                      onChange={(e) => setAssignAll(e.target.checked)}
                      className="h-4 w-4 rounded border-[#E5E7EB]"
                    />
                    <span>Semua Anggota</span>
                  </label>
                </div>

                {!assignAll && (
                  <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-[10px] border border-[#E5E7EB] p-3">
                    {teamMembers.length === 0 ? (
                      <p className="text-xs text-[#6B7280]">
                        Belum ada anggota aktif di tim Anda.
                      </p>
                    ) : (
                      teamMembers.map((m) => (
                        <label
                          key={m.id}
                          className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-sm text-[#1F2933]"
                        >
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(m.id)}
                            onChange={() => toggleMember(m.id)}
                            className="h-4 w-4 rounded border-[#E5E7EB]"
                          />
                          <span>
                            {m.full_name} (@{m.username})
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="min-h-[44px] rounded-[10px] border border-[#E5E7EB] px-4 text-sm font-medium text-[#4B5563] hover:bg-gray-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="min-h-[44px] rounded-[10px] bg-[#1E3A5F] px-5 text-sm font-semibold text-white hover:bg-[#162C49] disabled:opacity-50"
                >
                  {creating ? 'Menyimpan...' : 'Simpan Tugas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
