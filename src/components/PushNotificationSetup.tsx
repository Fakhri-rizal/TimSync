'use client';

import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Share,
  PlusSquare,
  Smartphone,
  AlertTriangle,
  Send,
  ChevronDown,
} from 'lucide-react';
import { useToast } from '@/components/ToastProvider';

const PUSH_TIMEOUT_MS = 10_000;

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

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutMessage: string
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function ensureServiceWorkerRegistered(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return await navigator.serviceWorker.ready;
}

export function PushNotificationSetup() {
  const { showToast } = useToast();
  const [supported, setSupported] = useState(false);
  const [isIosSafariBrowser, setIsIosSafariBrowser] = useState(false);
  const [permissionState, setPermissionState] =
    useState<NotificationPermission>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [showAndroidGuide, setShowAndroidGuide] = useState(false);
  const [statusError, setStatusError] = useState('');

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

    if ('Notification' in window) {
      setPermissionState(Notification.permission);
    }

    if (canPush) {
      withTimeout(
        ensureServiceWorkerRegistered(),
        PUSH_TIMEOUT_MS,
        'Pendaftaran Service Worker melebihi batas waktu.'
      )
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          setSubscribed(Boolean(sub));
        })
        .catch((err) => {
          console.error('[PUSH_INIT_ERROR]', err);
        });
    }
  }, []);

  async function handleEnablePush() {
    if (busy) return;
    setStatusError('');

    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
    if (!vapidKey) {
      const msg =
        'Kunci VAPID Web Push belum dikonfigurasi di server (.env.local).';
      setStatusError(msg);
      showToast('error', msg);
      return;
    }

    if (Notification.permission === 'denied') {
      setPermissionState('denied');
      const msg =
        'Izin notifikasi saat ini diblokir oleh browser. Ikuti panduan di bawah untuk membukanya.';
      setStatusError(msg);
      showToast('error', msg);
      return;
    }

    setBusy(true);
    const toastId = showToast('loading', 'Mengaktifkan notifikasi push...');

    try {
      const reg = await withTimeout(
        ensureServiceWorkerRegistered(),
        PUSH_TIMEOUT_MS,
        'Service Worker gagal siap dalam 10 detik. Pastikan /sw.js dapat diakses dan muat ulang halaman.'
      );

      const permission = await withTimeout(
        Notification.requestPermission(),
        PUSH_TIMEOUT_MS,
        'Permintaan izin notifikasi melebihi batas waktu 10 detik.'
      );
      setPermissionState(permission);

      if (permission !== 'granted') {
        const msg =
          permission === 'denied'
            ? 'Izin notifikasi diblokir oleh browser. Ikuti panduan di bawah untuk membuka blokir.'
            : 'Izin notifikasi belum diberikan.';
        setStatusError(msg);
        showToast('error', msg, toastId);
        return;
      }

      const appServerKey = urlBase64ToUint8Array(vapidKey);
      const sub = await withTimeout(
        reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey.buffer as ArrayBuffer,
        }),
        PUSH_TIMEOUT_MS,
        'Langganan push gagal dalam 10 detik. Jika memakai Brave, aktifkan "Use Google services for push messaging" di brave://settings/privacy.'
      );

      const json = sub.toJSON();
      const res = await withTimeout(
        fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: json.endpoint,
            keys: json.keys,
          }),
        }),
        PUSH_TIMEOUT_MS,
        'Gagal menyimpan langganan push ke server dalam 10 detik.'
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const msg =
          errData.error || 'Gagal mendaftarkan perangkat ke server.';
        console.error('[PUSH_SERVER_ERROR]', res.status, errData);
        setStatusError(msg);
        showToast('error', msg, toastId);
        return;
      }

      setSubscribed(true);
      showToast('success', 'Notifikasi Web Push aktif di perangkat ini.', toastId);
    } catch (err) {
      console.error('[PUSH_SUBSCRIBE_ERROR]', err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      let friendlyMsg = rawMsg;

      if (
        rawMsg.toLowerCase().includes('push service error') ||
        rawMsg.toLowerCase().includes('registration failed')
      ) {
        friendlyMsg =
          'Layanan push browser gagal dihubungi. Jika memakai Brave, aktifkan "Use Google services for push messaging" di brave://settings/privacy. Jika memakai Chrome/Edge, pastikan koneksi internet aktif.';
      }

      setStatusError(friendlyMsg);
      showToast('error', friendlyMsg, toastId);
    } finally {
      setBusy(false);
    }
  }

  async function handleDisablePush() {
    if (busy) return;
    setStatusError('');
    setBusy(true);
    const toastId = showToast('loading', 'Menonaktifkan notifikasi push...');

    try {
      const reg = await withTimeout(
        ensureServiceWorkerRegistered(),
        PUSH_TIMEOUT_MS,
        'Service Worker tidak merespons dalam 10 detik.'
      );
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
    } catch (err) {
      console.error('[PUSH_UNSUBSCRIBE_ERROR]', err);
      const msg =
        err instanceof Error ? err.message : 'Gagal menonaktifkan Web Push.';
      setStatusError(msg);
      showToast('error', msg, toastId);
    } finally {
      setBusy(false);
    }
  }

  async function handleTestPush() {
    if (testingPush) return;
    setStatusError('');
    setTestingPush(true);
    const toastId = showToast('loading', 'Menjadwalkan tes notifikasi...');
    try {
      const res = await withTimeout(
        fetch('/api/push/test', { method: 'POST' }),
        PUSH_TIMEOUT_MS,
        'Permintaan tes notifikasi melebihi batas waktu 10 detik.'
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'Gagal menjadwalkan tes notifikasi.';
        setStatusError(msg);
        showToast('error', msg, toastId);
        return;
      }
      showToast(
        'success',
        'Tes notifikasi akan dikirim dalam 15 detik. Anda bisa menutup aplikasi sekarang.',
        toastId
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal terhubung ke server.';
      setStatusError(msg);
      showToast('error', msg, toastId);
    } finally {
      setTestingPush(false);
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
          <div className="flex flex-wrap items-center gap-2">
            {subscribed && (
              <button
                type="button"
                disabled={testingPush || busy}
                onClick={handleTestPush}
                className="flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[#1E3A5F] bg-white px-4 text-sm font-semibold text-[#1E3A5F] transition hover:bg-[#FAFAF8] disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>{testingPush ? 'Menjadwalkan...' : 'Tes Notifikasi'}</span>
              </button>
            )}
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
                  <span>{busy ? 'Memproses...' : 'Nonaktifkan Push'}</span>
                </>
              ) : (
                <>
                  <Bell className="h-4 w-4" />
                  <span>{busy ? 'Mengaktifkan...' : 'Aktifkan Push'}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {statusError && (
        <div
          role="alert"
          className="rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {statusError}
        </div>
      )}

      {/* Panduan membuka blokir jika izin notifikasi diblokir */}
      {!isIosSafariBrowser && supported && permissionState === 'denied' && (
        <div className="rounded-[10px] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>Izin Notifikasi Diblokir Browser</span>
          </div>
          <p className="text-xs leading-relaxed text-amber-900">
            Untuk mengaktifkan kembali notifikasi di Chrome, Brave, atau Edge:
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-amber-900">
            <li>
              Klik ikon <strong>Pengaturan / Gembok</strong> di sebelah kiri
              alamat situs (address bar).
            </li>
            <li>
              Cari menu <strong>Notifikasi (Notifications)</strong> lalu ubah
              dari <em>Blokir</em> menjadi <strong>Izinkan (Allow)</strong>.
            </li>
            <li>
              Muat ulang halaman ini, lalu klik tombol{' '}
              <strong>Aktifkan Push</strong> kembali.
            </li>
          </ol>
        </div>
      )}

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
          Browser ini belum mendukung Web Push atau Service Worker tidak
          tersedia (pastikan memakai HTTPS atau localhost).
        </p>
      )}

      {/* Panduan opsional jika notifikasi terlambat di Android */}
      <div className="border-t border-[#E5E7EB] pt-3">
        <button
          type="button"
          onClick={() => setShowAndroidGuide((prev) => !prev)}
          className="flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[#1E3A5F] hover:underline"
        >
          <span>Notifikasi terlambat di Android?</span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${showAndroidGuide ? 'rotate-180' : ''}`}
          />
        </button>

        {showAndroidGuide && (
          <div className="mt-2 rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] p-4 text-xs leading-relaxed text-[#4B5563] space-y-1.5">
            <p className="font-semibold text-[#1F2933]">
              Pengaturan Baterai & Autostart Android:
            </p>
            <ol className="list-decimal space-y-1 pl-4">
              <li>
                Buka <strong>Setelan HP -&gt; Aplikasi -&gt; Chrome / TimSync -&gt; Baterai</strong>, lalu pilih{' '}
                <strong>Tidak dibatasi (Unrestricted)</strong> agar sistem tidak menidurkan proses latar belakang.
              </li>
              <li>
                Pada HP Xiaomi, Oppo, Vivo, atau Realme: aktifkan juga izin{' '}
                <strong>Mulai Otomatis (Autostart)</strong> untuk browser/aplikasi TimSync.
              </li>
              <li>
                Gunakan tombol <strong>Tes Notifikasi</strong> di atas, lalu tutup aplikasi dan tunggu 15 detik untuk memastikan notifikasi masuk.
              </li>
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
