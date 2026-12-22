'use client';

import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Share, PlusSquare, Smartphone } from 'lucide-react';
import { useToast } from '@/components/ToastProvider';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PushNotificationSetup() {
  const { showToast } = useToast();
  const [supported, setSupported] = useState(false);
  const [isIosSafariBrowser, setIsIosSafariBrowser] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ua = window.navigator.userAgent;
    const isIos =
      /iPad|iPhone|iPod/.test(ua) ||
      (window.navigator.platform === 'MacIntel' &&
        window.navigator.maxTouchPoints > 1);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in window.navigator &&
        (window.navigator as Navigator & { standalone?: boolean }).standalone ===
          true);

    if (isIos && !isStandalone) {
      setIsIosSafariBrowser(true);
    }

    const canPush =
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window;
    setSupported(canPush);

    if (canPush) {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          setSubscribed(Boolean(sub));
        })
        .catch(() => {});
    }
  }, []);

  async function handleEnablePush() {
    if (busy) return;
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
    if (!vapidKey) {
      showToast(
        'error',
        'Kunci VAPID Web Push belum dikonfigurasi di server (.env.local).'
      );
      return;
    }

    setBusy(true);
    const toastId = showToast('loading', 'Mengaktifkan notifikasi push...');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast('error', 'Izin notifikasi ditolak oleh browser.', toastId);
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      const appServerKey = urlBase64ToUint8Array(vapidKey);
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });

      const json = sub.toJSON();
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
        }),
      });
      if (!res.ok) {
        showToast('error', 'Gagal mendaftarkan perangkat ke server.', toastId);
        return;
      }
      setSubscribed(true);
      showToast('success', 'Notifikasi Web Push aktif di perangkat ini.', toastId);
    } catch {
      showToast('error', 'Gagal mengaktifkan Web Push.', toastId);
    } finally {
      setBusy(false);
    }
  }

  async function handleDisablePush() {
    if (busy) return;
    setBusy(true);
    const toastId = showToast('loading', 'Menonaktifkan notifikasi push...');
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setSubscribed(false);
      showToast('success', 'Notifikasi Web Push dinonaktifkan.', toastId);
    } catch {
      showToast('error', 'Gagal menonaktifkan Web Push.', toastId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-[10px] border border-[#E5E7EB] bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#1F2933]">
            Notifikasi Web Push Perangkat
          </h2>
          <p className="mt-0.5 text-sm text-[#6B7280]">
            Terima pemberitahuan langsung di HP atau desktop meskipun aplikasi
            sedang ditutup.
          </p>
        </div>

        {!isIosSafariBrowser && supported && (
          <button
            type="button"
            disabled={busy}
            onClick={subscribed ? handleDisablePush : handleEnablePush}
            className={`flex min-h-[44px] items-center gap-2 rounded-[10px] px-4 text-sm font-semibold transition disabled:opacity-50 ${
              subscribed
                ? 'border border-[#E5E7EB] bg-white text-[#1F2933] hover:bg-gray-50'
                : 'bg-[#1E3A5F] text-white hover:bg-[#162C49]'
            }`}
          >
            {subscribed ? (
              <>
                <BellOff className="h-4 w-4" />
                <span>Nonaktifkan Push</span>
              </>
            ) : (
              <>
                <Bell className="h-4 w-4" />
                <span>Aktifkan Push</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Panduan wajib iOS 16.4+ sebelum meminta izin notifikasi */}
      {isIosSafariBrowser && (
        <div className="rounded-[10px] border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <Smartphone className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
            <span>Panduan Khusus iPhone (iOS 16.4+)</span>
          </div>
          <p className="text-xs leading-relaxed text-blue-900">
            Di iPhone/iPad, notifikasi Web Push hanya bekerja setelah aplikasi
            dipasang ke Layar Utama:
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-blue-900">
            <li className="flex items-center gap-1.5">
              <span>Ketuk ikon Bagikan</span>
              <Share className="inline h-3.5 w-3.5" />
              <span>di bilah bawah Safari.</span>
            </li>
            <li className="flex items-center gap-1.5">
              <span>Pilih</span>
              <strong>Tambahkan ke Layar Utama</strong>
              <PlusSquare className="inline h-3.5 w-3.5" />
              <span>lalu ketuk Tambah.</span>
            </li>
            <li>
              Buka aplikasi <strong>TimSync</strong> dari Layar Utama, lalu
              aktifkan notifikasi di halaman ini.
            </li>
          </ol>
        </div>
      )}

      {!isIosSafariBrowser && !supported && (
        <p className="text-xs text-[#6B7280]">
          Browser ini belum mendukung Web Push atau Service Worker belum aktif.
        </p>
      )}
    </div>
  );
}
