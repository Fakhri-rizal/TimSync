import React from 'react';
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type TaskPriority,
  type TaskStatus,
} from '@/types/database';

const STATUS_CLASSES: Record<TaskStatus, string> = {
  belum_dikerjakan: 'bg-slate-100 text-slate-700 border-slate-200',
  sedang_dikerjakan: 'bg-blue-50 text-blue-700 border-blue-200',
  menunggu_review: 'bg-amber-50 text-amber-800 border-amber-200',
  selesai: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const PRIORITY_CLASSES: Record<TaskPriority, string> = {
  rendah: 'bg-gray-100 text-gray-700',
  sedang: 'bg-sky-50 text-sky-700',
  tinggi: 'bg-orange-50 text-orange-700',
  mendesak: 'bg-red-50 text-red-700',
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASSES[status]}`}
    >
      {TASK_STATUS_LABELS[status]}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${PRIORITY_CLASSES[priority]}`}
    >
      Prioritas: {TASK_PRIORITY_LABELS[priority]}
    </span>
  );
}

export function BlockedBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
      Terkendala
    </span>
  );
}

export function OverdueBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
      Terlambat
    </span>
  );
}

export function formatDeadlineWIB(iso: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(iso));
}
