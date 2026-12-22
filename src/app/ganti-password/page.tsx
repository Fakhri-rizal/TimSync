'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Loader2, LogOut } from 'lucide-react';
import { useToast } from '@/components/ToastProvider';

export default function ChangePasswordPage() {
  const router = useRouter();
  const { showToast } = useToast();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || redirecting) return;
    setErrorMsg('');

    if (newPassword.length < 8) {
      const msg = 'Password baru minimal 8 karakter.';
      setErrorMsg(msg);
      showToast('error', msg);
      return;
    }
    if (newPassword !== confirmPassword) {
      const msg = 'Konfirmasi password tidak cocok.';
      setErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    setLoading(true);
    setStatusMsg('Menyimpan password baru...');
    const toastId = showToast('loading', 'Menyimpan password baru...');
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal mengganti password.';
        setStatusMsg('');
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        setLoading(false);
        return;
      }

      setRedirecting(true);
      const okMsg = 'Password berhasil disimpan! Mengalihkan ke dasbor...';
      setStatusMsg(okMsg);
      showToast('success', okMsg, toastId);
      router.push('/dashboard?welcome=1');
      router.refresh();
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setStatusMsg('');
      setErrorMsg(msg);
      showToast('error', msg, toastId);
      setLoading(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAFAF8] px-4 py-8">
      <div className="w-full max-w-md rounded-[10px] border border-[#E5E7EB] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-[10px] bg-[#1E3A5F] text-white">
            <KeyRound className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold text-[#1F2933]">
            Wajib Ganti Password
          </h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            Untuk keamanan akun, Anda harus mengganti password awal sebelum
            melanjutkan ke aplikasi.
          </p>
        </div>

        {statusMsg && (
          <div
            role="status"
            className="mb-4 flex items-center gap-2 rounded-[10px] border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mb-4 rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="newPassword"
              className="mb-1.5 block text-sm font-medium text-[#1F2933]"
            >
              Password Baru
            </label>
            <input
              id="newPassword"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimal 8 karakter"
              className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#1E3A5F]"
            />
          </div>

          <div>
            <label
              htmlFor="confirmPassword"
              className="mb-1.5 block text-sm font-medium text-[#1F2933]"
            >
              Konfirmasi Password Baru
            </label>
            <input
              id="confirmPassword"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Ulangi password baru"
              className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#1E3A5F]"
            />
          </div>

          <div className="flex flex-col gap-2 pt-2">
            <button
              type="submit"
              disabled={loading || redirecting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-60"
            >
              {(loading || redirecting) && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              <span>
                {redirecting
                  ? 'Mengalihkan...'
                  : loading
                    ? 'Menyimpan...'
                    : 'Simpan Password Baru'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] border border-[#E5E7EB] bg-white px-4 py-2.5 text-sm font-medium text-[#4B5563] hover:bg-gray-50"
            >
              <LogOut className="h-4 w-4" />
              <span>Keluar</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
