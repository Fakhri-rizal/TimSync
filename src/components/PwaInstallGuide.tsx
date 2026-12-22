'use client';

import React, { useEffect, useState } from 'react';
import { Download, Monitor, Smartphone, Share, PlusSquare } from 'lucide-react';
import { useToast } from '@/components/ToastProvider';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaInstallGuide() {
  const { showToast } = useToast();
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in window.navigator &&
        (window.navigator as Navigator & { standalone?: boolean }).standalone ===
          true);
    setIsStandalone(standalone);

    const handlePrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    return () => window.removeEventListener('beforeinstallprompt', handlePrompt);
  }, []);

  async function handleInstallClick() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('success', 'TimSync sedang dipasang ke perangkat Anda.');
      setDeferredPrompt(null);
    }
  }

  return (
    <div className="rounded-[10px] border border-[#E5E7EB] bg-white p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#1F2933]">
            Pasang Aplikasi (PWA)
          </h2>
          <p className="mt-0.5 text-sm text-[#6B7280]">
            {isStandalone
              ? 'TimSync sudah berjalan dalam mode aplikasi terpasang.'
              : 'Pasang TimSync di layar utama HP atau desktop untuk akses cepat.'}
          </p>
        </div>

        {!isStandalone && deferredPrompt && (
          <button
            type="button"
            onClick={handleInstallClick}
            className="flex min-h-[44px] items-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 text-sm font-semibold text-white transition hover:bg-[#162C49]"
          >
            <Download className="h-4 w-4" />
            <span>Pasang TimSync</span>
          </button>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1E3A5F]">
            <Smartphone className="h-4 w-4 shrink-0" />
            <span>Android (Chrome)</span>
          </div>
          <p className="text-xs leading-relaxed text-[#4B5563]">
            Ketuk menu titik tiga (⋮) di pojok kanan atas Chrome, lalu pilih{' '}
            <strong>Tambahkan ke layar utama</strong> atau{' '}
            <strong>Instal aplikasi</strong>.
          </p>
        </div>

        <div className="rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1E3A5F]">
            <Share className="h-4 w-4 shrink-0" />
            <span>iPhone (Safari iOS 16.4+)</span>
          </div>
          <p className="text-xs leading-relaxed text-[#4B5563]">
            Ketuk ikon <strong>Bagikan</strong> di bilah bawah Safari, lalu pilih{' '}
            <PlusSquare className="inline h-3.5 w-3.5" />{' '}
            <strong>Tambahkan ke Layar Utama</strong> agar bisa menerima push
            notifikasi.
          </p>
        </div>

        <div className="rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1E3A5F]">
            <Monitor className="h-4 w-4 shrink-0" />
            <span>Windows (Chrome / Edge)</span>
          </div>
          <p className="text-xs leading-relaxed text-[#4B5563]">
            Klik ikon <strong>Instal</strong> di sisi kanan bilah alamat browser
            (address bar) atau melalui menu browser -&gt;{' '}
            <strong>Instal TimSync</strong>.
          </p>
        </div>
      </div>
    </div>
  );
}
