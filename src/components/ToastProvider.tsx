'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, Loader2, AlertCircle, X } from 'lucide-react';

export type ToastType = 'loading' | 'success' | 'error';

interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  showToast: (type: ToastType, message: string, id?: string) => string;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (type: ToastType, message: string, customId?: string) => {
      const id =
        customId || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      setToasts((prev) => {
        const exists = prev.some((t) => t.id === id);
        if (exists) {
          return prev.map((t) => (t.id === id ? { id, type, message } : t));
        }
        return [...prev.slice(-3), { id, type, message }];
      });

      if (type !== 'loading') {
        const timeout = type === 'error' ? 6000 : 4000;
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, timeout);
      }

      return id;
    },
    []
  );

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      {/* Posisi di atas (top-4) agar tidak pernah menutupi tombol bawah atau navigasi bawah di HP */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 top-4 z-50 flex flex-col items-end gap-2 md:left-auto md:right-4 md:w-full md:max-w-sm"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex w-full items-center justify-between gap-3 rounded-[10px] border px-4 py-3 text-sm shadow-md ${
              toast.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : toast.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-blue-200 bg-blue-50 text-blue-900'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              {toast.type === 'loading' && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
              )}
              {toast.type === 'success' && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              )}
              {toast.type === 'error' && (
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              )}
              <span className="break-words">{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Tutup notifikasi"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[8px] opacity-70 hover:bg-black/5 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast harus digunakan di dalam ToastProvider');
  }
  return ctx;
}
