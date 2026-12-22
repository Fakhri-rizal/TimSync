'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';

interface WelcomeToastProps {
  fullName: string;
  show: boolean;
}

export function WelcomeToast({ fullName, show }: WelcomeToastProps) {
  const [visible, setVisible] = useState(show);

  useEffect(() => {
    if (!show) return;
    setVisible(true);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('welcome')) {
        url.searchParams.delete('welcome');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
    }
    const timer = setTimeout(() => setVisible(false), 6000);
    return () => clearTimeout(timer);
  }, [show]);

  if (!visible) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
    >
      <div className="flex items-center gap-2.5">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
        <span>
          Selamat datang di Dasbor TimSync, <strong>{fullName}</strong>! Anda
          berhasil masuk.
        </span>
      </div>
      <button
        type="button"
        onClick={() => setVisible(false)}
        aria-label="Tutup notifikasi"
        className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[8px] text-emerald-700 hover:bg-emerald-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
