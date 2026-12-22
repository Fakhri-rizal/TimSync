'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BellRing,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileUp,
  Link2,
  MessageSquare,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  isAssigneeOverdue,
  ROLE_LABELS,
  type Task,
  type TaskNote,
  type TaskPriority,
  type TaskReminder,
  type TaskStatus,
  type UserRole,
} from '@/types/database';
import { createClient as createBrowserSupabase } from '@/lib/supabase/client';
import {
  BlockedBadge,
  formatDeadlineWIB,
  OverdueBadge,
  PriorityBadge,
  StatusBadge,
} from '@/components/TaskBadges';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/ToastProvider';

interface TaskDetailClientProps {
  role: UserRole;
  currentUserId: string;
  initialTask: Task;
  initialNotes: TaskNote[];
  initialReminders: TaskReminder[];
}

const MEMBER_ALLOWED_STATUSES: { value: Exclude<TaskStatus, 'selesai'>; label: string }[] = [
  { value: 'belum_dikerjakan', label: 'Belum Dikerjakan' },
  { value: 'sedang_dikerjakan', label: 'Sedang Dikerjakan' },
  { value: 'menunggu_review', label: 'Menunggu Review' },
];

export function TaskDetailClient({
  role,
  currentUserId,
  initialTask,
  initialNotes,
  initialReminders,
}: TaskDetailClientProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [task, setTask] = useState<Task>(initialTask);
  const [notes, setNotes] = useState<TaskNote[]>(initialNotes);
  const [reminders, setReminders] = useState<TaskReminder[]>(initialReminders);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [remindingUserId, setRemindingUserId] = useState<string | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [sendingNote, setSendingNote] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Edit Task (Ketua)
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(task.title);
  const [editDesc, setEditDesc] = useState(task.description);
  const [editPriority, setEditPriority] = useState<TaskPriority>(task.priority);
  const [editDeadline, setEditDeadline] = useState(() => {
    const d = new Date(task.deadline);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });

  // Delete Task (Ketua)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Blocked Reason (Anggota)
  const ownAssignment = task.assignees.find((a) => a.user_id === currentUserId);
  const [blockedReason, setBlockedReason] = useState(
    ownAssignment?.blocked_reason ?? ''
  );

  // Evidence (Anggota)
  const [linkUrl, setLinkUrl] = useState(
    ownAssignment?.evidence_type === 'link'
      ? ownAssignment.evidence_url ?? ''
      : ''
  );
  const [uploadingFile, setUploadingFile] = useState(false);

  // Return Task Note (Ketua)
  const [returningUserId, setReturningUserId] = useState<string | null>(null);
  const [returnNote, setReturnNote] = useState('');

  const refreshTaskAndNotes = useCallback(async () => {
    try {
      const [taskRes, notesRes] = await Promise.all([
        fetch(`/api/tasks/${task.id}`),
        fetch(`/api/tasks/${task.id}/notes`),
      ]);
      if (taskRes.ok) {
        const tData = await taskRes.json();
        if (tData.task) setTask(tData.task);
      }
      if (notesRes.ok) {
        const nData = await notesRes.json();
        if (nData.notes) setNotes(nData.notes);
      }
    } catch {
      // Abaikan error jaringan sesaat pada realtime sync
    }
  }, [task.id]);

  useEffect(() => {
    const supabase = createBrowserSupabase();
    const channel = supabase
      .channel(`task-detail-${task.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'task_notes',
          filter: `task_id=eq.${task.id}`,
        },
        () => {
          void refreshTaskAndNotes();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'task_assignees',
          filter: `task_id=eq.${task.id}`,
        },
        () => {
          void refreshTaskAndNotes();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [task.id, refreshTaskAndNotes]);

  useEffect(() => {
    if (role !== 'ketua' && role !== 'manpro') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [role]);

  function getReminderRemainingMs(recipientId: string): number {
    const rec = reminders.find((r) => r.recipient_id === recipientId);
    if (!rec) return 0;
    const diff =
      new Date(rec.last_reminded_at).getTime() + 3 * 60 * 60 * 1000 - nowMs;
    return diff > 0 ? diff : 0;
  }

  function formatCooldown(ms: number): string {
    const totalSec = Math.ceil(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `${h}j ${m}m ${s}d`;
    if (m > 0) return `${m}m ${s}d`;
    return `${s}d`;
  }

  async function handleRemind(recipientId: string, recipientName: string) {
    if (remindingUserId) return;
    setRemindingUserId(recipientId);
    const toastId = showToast('loading', `Mengirim pengingat ke ${recipientName}...`);
    try {
      const res = await fetch(`/api/tasks/${task.id}/remind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient_id: recipientId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Gagal mengirim pengingat.', toastId);
        return;
      }
      if (data.reminder) {
        setReminders((prev) => {
          const filtered = prev.filter((r) => r.recipient_id !== recipientId);
          return [...filtered, data.reminder];
        });
      }
      showToast('success', `Pengingat berhasil dikirim ke ${recipientName}.`, toastId);
    } catch {
      showToast('error', 'Gagal terhubung ke server.', toastId);
    } finally {
      setRemindingUserId(null);
    }
  }

  async function handleSendNote(e: React.FormEvent) {
    e.preventDefault();
    if (sendingNote || !noteInput.trim()) return;
    setSendingNote(true);
    const toastId = showToast('loading', 'Mengirim note...');
    try {
      const res = await fetch(`/api/tasks/${task.id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: noteInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Gagal mengirim note.', toastId);
        return;
      }
      setNotes((prev) =>
        prev.some((n) => n.id === data.note.id) ? prev : [...prev, data.note]
      );
      setNoteInput('');
      showToast('success', 'Note berhasil dikirim.', toastId);
    } catch {
      showToast('error', 'Gagal terhubung ke server.', toastId);
    } finally {
      setSendingNote(false);
    }
  }

  async function mutateAssignee(payload: Record<string, unknown>, okText: string) {
    if (busy) return false;
    setErrorMsg('');
    setSuccessMsg('');
    setBusy(true);
    const toastId = showToast('loading', 'Memproses perubahan tugas...');
    try {
      const res = await fetch(`/api/tasks/${task.id}/assignee`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal memperbarui tugas.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return false;
      }
      setTask(data.task);
      setSuccessMsg(okText);
      showToast('success', okText, toastId);
      return true;
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErrorMsg('');
    setSuccessMsg('');
    setBusy(true);
    const toastId = showToast('loading', 'Menyimpan perubahan tugas...');
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDesc.trim(),
          priority: editPriority,
          deadline: editDeadline,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal mengubah tugas.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return;
      }
      setTask(data.task);
      setEditing(false);
      setSuccessMsg('Detail tugas berhasil diperbarui.');
      showToast('success', 'Detail tugas berhasil diperbarui.', toastId);
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTask() {
    if (busy) return;
    setBusy(true);
    const toastId = showToast('loading', 'Menghapus tugas...');
    try {
      const res = await fetch(`/api/tasks/${task.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json();
        const msg = data.error || 'Gagal menghapus tugas.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        setShowDeleteConfirm(false);
        return;
      }
      showToast('success', 'Tugas berhasil dihapus.', toastId);
      router.push('/tugas');
      router.refresh();
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || uploadingFile) return;
    setErrorMsg('');
    setSuccessMsg('');
    setUploadingFile(true);
    const toastId = showToast('loading', 'Mengunggah file bukti...');

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`/api/tasks/${task.id}/evidence`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal mengunggah bukti.';
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        return;
      }
      setTask(data.task);
      setSuccessMsg('File bukti berhasil diunggah.');
      showToast('success', 'File bukti berhasil diunggah.', toastId);
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setErrorMsg(msg);
      showToast('error', msg, toastId);
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  }

  async function handleReturnSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!returningUserId) return;
    const ok = await mutateAssignee(
      {
        action: 'return_task',
        assignee_user_id: returningUserId,
        return_note: returnNote.trim(),
      },
      'Tugas dikembalikan ke anggota dengan catatan.'
    );
    if (ok) {
      setReturningUserId(null);
      setReturnNote('');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/tugas"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[#E5E7EB] bg-white px-4 text-sm font-medium text-[#1F2933] hover:bg-gray-50"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Daftar Tugas</span>
        </Link>

        {role === 'ketua' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setEditing((prev) => !prev)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#E5E7EB] bg-white px-4 text-sm font-medium text-[#1F2933] hover:bg-gray-50"
            >
              <Pencil className="h-4 w-4" />
              <span>{editing ? 'Batal Edit' : 'Edit Tugas'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-red-200 bg-white px-4 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" />
              <span>Hapus Tugas</span>
            </button>
          </div>
        )}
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

      {/* Detail Tugas */}
      <div className="rounded-[10px] border border-[#E5E7EB] bg-white p-6">
        {editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-[#1F2933]">
                Judul Tugas
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-[#1F2933]">
                Deskripsi
              </label>
              <textarea
                rows={4}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="w-full rounded-[10px] border border-[#E5E7EB] p-3 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-[#1F2933]">
                  Prioritas
                </label>
                <select
                  value={editPriority}
                  onChange={(e) =>
                    setEditPriority(e.target.value as TaskPriority)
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
                  value={editDeadline}
                  onChange={(e) => setEditDeadline(e.target.value)}
                  className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3 text-sm outline-none focus:border-[#1E3A5F]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-[10px] bg-[#1E3A5F] px-5 text-sm font-semibold text-white hover:bg-[#162C49] disabled:opacity-50"
            >
              {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </form>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <PriorityBadge priority={task.priority} />
              {task.team && (
                <span className="rounded-full border border-[#E5E7EB] bg-[#FAFAF8] px-2.5 py-0.5 text-xs font-medium text-[#4B5563]">
                  Tim: {task.team.name}
                </span>
              )}
            </div>
            <h1 className="mt-3 text-2xl font-bold text-[#1F2933]">
              {task.title}
            </h1>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#4B5563]">
              {task.description || 'Tidak ada deskripsi tambahan.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-[#E5E7EB] pt-4 text-xs text-[#6B7280]">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[#1E3A5F]" />
                Deadline: {formatDeadlineWIB(task.deadline)} WIB
              </span>
              {task.creator && (
                <span>
                  Dibuat oleh: {task.creator.full_name} (@{task.creator.username})
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Progres & Aksi per Penerima */}
      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-[#1F2933]">
          Progres Penerima Tugas
        </h2>

        {task.assignees.map((a) => {
          const isOwn = a.user_id === currentUserId;
          const overdue = isAssigneeOverdue(task.deadline, a.status);

          return (
            <div
              key={a.id}
              className="rounded-[10px] border border-[#E5E7EB] bg-white p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#1F2933]">
                    {a.user?.full_name ?? 'Anggota'}
                  </p>
                  <p className="text-xs text-[#6B7280]">@{a.user?.username}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={a.status} />
                  {a.is_blocked && <BlockedBadge />}
                  {overdue && <OverdueBadge />}
                </div>
              </div>

              {a.is_blocked && a.blocked_reason && (
                <div className="rounded-[10px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
                  <span className="font-semibold">Alasan Terkendala: </span>
                  {a.blocked_reason}
                </div>
              )}

              {a.return_note && (
                <div className="rounded-[10px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                  <span className="font-semibold">Catatan Pengembalian Ketua: </span>
                  {a.return_note}
                </div>
              )}

              {a.evidence_url && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] px-3.5 py-2.5 text-sm">
                  <span className="text-[#4B5563]">
                    Bukti ({a.evidence_type === 'file' ? 'File Unggahan' : 'Tautan'}):
                  </span>
                  <a
                    href={
                      a.evidence_type === 'file'
                        ? `/api/tasks/${task.id}/evidence?path=${encodeURIComponent(a.evidence_url)}`
                        : a.evidence_url
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-[#1E3A5F] hover:underline"
                  >
                    <span>Lihat Bukti</span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              )}

              {/* Tombol Ingatkan untuk Ketua & Manpro */}
              {(role === 'ketua' || role === 'manpro') &&
                a.status !== 'selesai' &&
                (() => {
                  const remMs = getReminderRemainingMs(a.user_id);
                  const inCooldown = remMs > 0;
                  const isSending = remindingUserId === a.user_id;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-3">
                      <span className="text-xs text-[#6B7280]">
                        {inCooldown
                          ? `Jeda pengingat: sisa ${formatCooldown(remMs)}`
                          : 'Kirim pengingat ke penerima ini'}
                      </span>
                      <button
                        type="button"
                        disabled={inCooldown || isSending}
                        onClick={() =>
                          handleRemind(
                            a.user_id,
                            a.user?.full_name ?? a.user?.username ?? 'Anggota'
                          )
                        }
                        className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#1E3A5F] bg-white px-4 text-sm font-medium text-[#1E3A5F] transition hover:bg-[#FAFAF8] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <BellRing className="h-4 w-4" />
                        <span>
                          {isSending
                            ? 'Mengirim...'
                            : inCooldown
                              ? `Tunggu ${formatCooldown(remMs)}`
                              : 'Ingatkan'}
                        </span>
                      </button>
                    </div>
                  );
                })()}

              {/* Kontrol untuk Anggota pada tugasnya sendiri */}
              {isOwn && a.status !== 'selesai' && (
                <div className="space-y-4 border-t border-[#E5E7EB] pt-4">
                  <div>
                    <p className="mb-2 text-xs font-medium uppercase tracking-wider text-[#6B7280]">
                      Ubah Status Pengerjaan
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {MEMBER_ALLOWED_STATUSES.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={busy || a.status === opt.value}
                          onClick={() =>
                            mutateAssignee(
                              { action: 'update_status', status: opt.value },
                              `Status diubah menjadi ${opt.label}.`
                            )
                          }
                          className={`min-h-[44px] rounded-[10px] px-4 text-sm font-medium transition ${
                            a.status === opt.value
                              ? 'bg-[#1E3A5F] text-white'
                              : 'border border-[#E5E7EB] bg-white text-[#1F2933] hover:bg-gray-50'
                          } disabled:opacity-60`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Tanda Terkendala */}
                  <div className="rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-[#1F2933]">
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                      <span>Laporan Kendala</span>
                    </div>
                    <input
                      type="text"
                      value={blockedReason}
                      onChange={(e) => setBlockedReason(e.target.value)}
                      placeholder="Tuliskan alasan kendala (wajib jika menandai Terkendala)"
                      className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          mutateAssignee(
                            {
                              action: 'toggle_blocked',
                              is_blocked: true,
                              blocked_reason: blockedReason,
                            },
                            'Tugas ditandai Terkendala.'
                          )
                        }
                        className="min-h-[44px] rounded-[10px] border border-rose-200 bg-white px-4 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        Tandai Terkendala
                      </button>
                      {a.is_blocked && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            mutateAssignee(
                              {
                                action: 'toggle_blocked',
                                is_blocked: false,
                              },
                              'Status kendala dihapus.'
                            )
                          }
                          className="min-h-[44px] rounded-[10px] border border-[#E5E7EB] bg-white px-4 text-sm font-medium text-[#1F2933] hover:bg-gray-50 disabled:opacity-50"
                        >
                          Kendala Selesai
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Unggah Bukti File atau Link */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-[10px] border border-[#E5E7EB] p-4 space-y-2">
                      <p className="flex items-center gap-1.5 text-sm font-medium text-[#1F2933]">
                        <FileUp className="h-4 w-4 text-[#1E3A5F]" />
                        <span>Unggah File Bukti</span>
                      </p>
                      <p className="text-xs text-[#6B7280]">
                        JPG, PNG, WEBP, atau PDF (maks. 5 MB)
                      </p>
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] px-4 text-sm font-medium text-[#1F2933] hover:bg-gray-100">
                        <span>
                          {uploadingFile ? 'Mengunggah...' : 'Pilih File'}
                        </span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf"
                          disabled={uploadingFile}
                          onChange={handleFileUpload}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    <div className="rounded-[10px] border border-[#E5E7EB] p-4 space-y-2">
                      <p className="flex items-center gap-1.5 text-sm font-medium text-[#1F2933]">
                        <Link2 className="h-4 w-4 text-[#1E3A5F]" />
                        <span>Atau Tautan Bukti</span>
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="url"
                          value={linkUrl}
                          onChange={(e) => setLinkUrl(e.target.value)}
                          placeholder="https://..."
                          className="min-h-[44px] min-w-0 flex-1 rounded-[10px] border border-[#E5E7EB] px-3 text-sm outline-none focus:border-[#1E3A5F]"
                        />
                        <button
                          type="button"
                          disabled={busy || !linkUrl.trim()}
                          onClick={() =>
                            mutateAssignee(
                              {
                                action: 'save_link_evidence',
                                evidence_url: linkUrl.trim(),
                              },
                              'Tautan bukti berhasil disimpan.'
                            )
                          }
                          className="min-h-[44px] shrink-0 rounded-[10px] bg-[#1E3A5F] px-4 text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-50"
                        >
                          Simpan
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Kontrol Review untuk Ketua */}
              {role === 'ketua' && a.status === 'menunggu_review' && (
                <div className="border-t border-[#E5E7EB] pt-4 space-y-3">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#6B7280]">
                    Review Ketua Tim
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        mutateAssignee(
                          { action: 'approve', assignee_user_id: a.user_id },
                          `Tugas ${a.user?.full_name ?? ''} disetujui Selesai.`
                        )
                      }
                      className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Setujui Selesai</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setReturningUserId(a.user_id);
                        setReturnNote('');
                      }}
                      className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-amber-300 bg-amber-50 px-4 text-sm font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Kembalikan (Wajib Note)</span>
                    </button>
                  </div>

                  {returningUserId === a.user_id && (
                    <form
                      onSubmit={handleReturnSubmit}
                      className="rounded-[10px] border border-amber-200 bg-amber-50/60 p-4 space-y-3"
                    >
                      <label className="block text-sm font-medium text-[#1F2933]">
                        Catatan Pengembalian (Wajib Diisi)
                      </label>
                      <textarea
                        rows={2}
                        required
                        minLength={3}
                        value={returnNote}
                        onChange={(e) => setReturnNote(e.target.value)}
                        placeholder="Jelaskan bagian yang perlu diperbaiki..."
                        className="w-full rounded-[10px] border border-[#E5E7EB] bg-white p-3 text-sm outline-none focus:border-[#1E3A5F]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={busy}
                          className="min-h-[44px] rounded-[10px] bg-[#1E3A5F] px-4 text-sm font-semibold text-white hover:bg-[#162C49] disabled:opacity-50"
                        >
                          {busy ? 'Mengirim...' : 'Kirim Pengembalian'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReturningUserId(null)}
                          className="min-h-[44px] rounded-[10px] border border-[#E5E7EB] bg-white px-4 text-sm font-medium text-[#4B5563]"
                        >
                          Batal
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={showDeleteConfirm}
        title="Hapus Tugas Ini?"
        description={`Tugas "${task.title}" beserta seluruh progres dan lampirannya akan dihapus permanen.`}
        confirmLabel="Ya, Hapus Tugas"
        destructive
        loading={busy}
        onConfirm={handleDeleteTask}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      {/* Bagian Note / Komentar Tugas */}
      <div className="rounded-[10px] border border-[#E5E7EB] bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[#1F2933]">
            <MessageSquare className="h-5 w-5 text-[#1E3A5F]" />
            <span>Note & Diskusi ({notes.length})</span>
          </h2>
          <span className="text-xs text-[#6B7280]">Sinkronisasi langsung</span>
        </div>

        {notes.length === 0 ? (
          <p className="rounded-[10px] border border-dashed border-[#E5E7EB] bg-[#FAFAF8] p-4 text-center text-sm text-[#6B7280]">
            Belum ada note pada tugas ini.
          </p>
        ) : (
          <div className="space-y-3">
            {notes.map((n) => (
              <div
                key={n.id}
                className={`rounded-[10px] border p-3.5 text-sm ${
                  n.is_return_note
                    ? 'border-amber-200 bg-amber-50'
                    : 'border-[#E5E7EB] bg-[#FAFAF8]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#1F2933]">
                      {n.author?.full_name ?? 'Pengguna'}
                    </span>
                    {n.author?.role && (
                      <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] font-medium text-[#4B5563]">
                        {ROLE_LABELS[n.author.role]}
                      </span>
                    )}
                    {n.is_return_note && (
                      <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        Note Pengembalian
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-[#6B7280]">
                    {formatDeadlineWIB(n.created_at)} WIB
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-[#1F2933]">
                  {n.content}
                </p>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleSendNote} className="space-y-3 pt-2">
          <textarea
            rows={2}
            required
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Tulis note atau balasan untuk tugas ini..."
            className="w-full rounded-[10px] border border-[#E5E7EB] p-3 text-sm outline-none focus:border-[#1E3A5F]"
          />
          <button
            type="submit"
            disabled={sendingNote || !noteInput.trim()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] bg-[#1E3A5F] px-5 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>{sendingNote ? 'Mengirim...' : 'Kirim Note'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
