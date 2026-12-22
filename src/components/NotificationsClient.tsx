'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, ExternalLink, MessageCircle, Save } from 'lucide-react';
import type { AppNotification, NotificationType } from '@/types/database';
import { createClient as createBrowserSupabase } from '@/lib/supabase/client';
import { useToast } from '@/components/ToastProvider';
import { PushNotificationSetup } from '@/components/PushNotificationSetup';
import { PwaInstallGuide } from '@/components/PwaInstallGuide';

interface NotificationsClientProps {
  userId: string;
  username: string;
  fullName: string;
  notificationEmail: string;
  initialWhatsappNumber: string;
  initialNotifications: AppNotification[];
}

const TYPE_LABELS: Record<NotificationType, string> = {
  tugas_baru: 'Tugas Baru',
  note_baru: 'Note Baru',
  ubah_status: 'Status Tugas',
  h_minus_1: 'H-1 Deadline',
  terlambat: 'Terlambat',
  ingatkan: 'Pengingat',
};

export function NotificationsClient({
  userId,
  username,
  fullName,
  notificationEmail,
  initialWhatsappNumber,
  initialNotifications,
}: NotificationsClientProps) {
  const { showToast } = useToast();
  const [items, setItems] = useState<AppNotification[]>(initialNotifications);
  const [busy, setBusy] = useState(false);
  const [waNumber, setWaNumber] = useState(initialWhatsappNumber);
  const [savingWa, setSavingWa] = useState(false);

  useEffect(() => {
    const supabase = createBrowserSupabase();
    const channel = supabase
      .channel(`notifications-list-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        async () => {
          const res = await fetch('/api/notifications');
          if (res.ok) {
            const data = await res.json();
            if (data.notifications) setItems(data.notifications);
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  async function markAllRead() {
    if (busy) return;
    setBusy(true);
    const toastId = showToast('loading', 'Menandai semua notifikasi...');
    try {
      const res = await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markAll: true }),
      });
      if (!res.ok) {
        showToast('error', 'Gagal menandai notifikasi.', toastId);
        return;
      }
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      showToast('success', 'Semua notifikasi ditandai telah dibaca.', toastId);
    } catch {
      showToast('error', 'Gagal terhubung ke server.', toastId);
    } finally {
      setBusy(false);
    }
  }

  async function markOneRead(id: string) {
    setItems((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
    );
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
  }

  async function handleSaveWhatsapp(e: React.FormEvent) {
    e.preventDefault();
    if (savingWa) return;
    setSavingWa(true);
    const toastId = showToast('loading', 'Menyimpan nomor WhatsApp...');
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          full_name: fullName,
          notification_email: notificationEmail,
          whatsapp_number: waNumber.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Gagal menyimpan nomor WhatsApp.', toastId);
        return;
      }
      setWaNumber(data.profile?.whatsapp_number ?? '');
      showToast(
        'success',
        data.profile?.whatsapp_number
          ? 'Nomor WhatsApp berhasil dihubungkan ke akun Anda.'
          : 'Nomor WhatsApp dihapus dari akun Anda.',
        toastId
      );
    } catch {
      showToast('error', 'Gagal terhubung ke server.', toastId);
    } finally {
      setSavingWa(false);
    }
  }

  const unreadCount = items.filter((n) => !n.is_read).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[#1F2933]">
            <Bell className="h-6 w-6 text-[#1E3A5F]" />
            <span>Notifikasi</span>
          </h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            {unreadCount > 0
              ? `Ada ${unreadCount} notifikasi belum dibaca.`
              : 'Semua notifikasi sudah dibaca.'}
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={markAllRead}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border border-[#1E3A5F] bg-white px-4 text-sm font-semibold text-[#1E3A5F] transition hover:bg-[#FAFAF8] disabled:opacity-50"
          >
            <CheckCheck className="h-4 w-4" />
            <span>Tandai Semua Dibaca</span>
          </button>
        )}
      </div>

      {/* Pengaturan Nomor WhatsApp Akun */}
      <form
        onSubmit={handleSaveWhatsapp}
        className="rounded-[10px] border border-[#E5E7EB] bg-white p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-emerald-600" />
          <h2 className="text-base font-semibold text-[#1F2933]">
            Notifikasi WhatsApp Akun (@{username})
          </h2>
        </div>
        <p className="text-xs text-[#6B7280]">
          Masukkan nomor WhatsApp Anda (format <span className="font-mono">628...</span>). Satu nomor hanya terhubung ke satu akun dan tidak dapat tertimpa akun lain.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="tel"
            value={waNumber}
            onChange={(e) => setWaNumber(e.target.value)}
            placeholder="Contoh: 6281234567890"
            className="min-h-[44px] flex-1 rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
          />
          <button
            type="submit"
            disabled={savingWa}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-5 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{savingWa ? 'Menyimpan...' : 'Simpan Nomor WA'}</span>
          </button>
        </div>
      </form>

      <PushNotificationSetup />
      <PwaInstallGuide />

      {items.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[#E5E7EB] bg-white p-10 text-center text-sm text-[#6B7280]">
          Belum ada notifikasi.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((n) => (
            <div
              key={n.id}
              className={`rounded-[10px] border p-4 transition ${
                n.is_read
                  ? 'border-[#E5E7EB] bg-white'
                  : 'border-[#1E3A5F]/40 bg-blue-50/30'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#1E3A5F]/10 px-2.5 py-0.5 text-xs font-semibold text-[#1E3A5F]">
                    {TYPE_LABELS[n.type]}
                  </span>
                  {!n.is_read && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      Baru
                    </span>
                  )}
                </div>
                <span className="text-xs text-[#6B7280]">
                  {new Intl.DateTimeFormat('id-ID', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Asia/Jakarta',
                  }).format(new Date(n.created_at))}{' '}
                  WIB
                </span>
              </div>

              <h3 className="mt-2 text-sm font-semibold text-[#1F2933]">
                {n.title}
              </h3>
              <p className="mt-1 text-sm text-[#4B5563]">{n.body}</p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {n.task_id && (
                  <Link
                    href={`/tugas/${n.task_id}`}
                    onClick={() => {
                      if (!n.is_read) void markOneRead(n.id);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 text-xs font-medium text-[#1E3A5F] hover:bg-gray-50"
                  >
                    <span>Buka Tugas</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                )}
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => markOneRead(n.id)}
                    className="min-h-[44px] rounded-[10px] px-3 text-xs font-medium text-[#4B5563] hover:bg-gray-100"
                  >
                    Tandai Dibaca
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
