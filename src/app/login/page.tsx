'use client';

import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2, Lock, Users, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { useToast } from '@/components/ToastProvider';
import { broadcastAuthEvent } from '@/lib/session-sync';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();
  const urlError = searchParams.get('error');

  const [mode, setMode] = useState<'team' | 'management'>('team');
  const [teamCode, setTeamCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState(
    urlError === 'akun_nonaktif'
      ? 'Sesi diakhiri karena akun atau tim Anda tidak aktif.'
      : urlError === 'sesi_habis'
        ? 'Sesi Anda berakhir otomatis karena tidak ada aktivitas selama 30 menit.'
        : ''
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || redirecting) return;
    setErrorMsg('');
    setStatusMsg('Sedang memeriksa akun dan menyambungkan sesi...');
    setLoading(true);
    const toastId = showToast('loading', 'Memeriksa akun...');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          teamCode: mode === 'team' ? teamCode.trim().toUpperCase() : undefined,
          username: username.trim(),
          password,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal masuk. Periksa kembali data Anda.';
        setStatusMsg('');
        setErrorMsg(msg);
        showToast('error', msg, toastId);
        setLoading(false);
        return;
      }

      setRedirecting(true);
      if (data.userId) {
        broadcastAuthEvent({
          type: 'USER_CHANGED',
          userId: data.userId,
          ts: Date.now(),
        });
      }
      if (data.mustChangePassword) {
        const msg =
          'Login berhasil! Mengalihkan ke halaman wajib ganti password...';
        setStatusMsg(msg);
        showToast('success', msg, toastId);
        router.push('/ganti-password');
      } else {
        const msg = 'Login berhasil! Mengalihkan ke dasbor...';
        setStatusMsg(msg);
        showToast('success', msg, toastId);
        router.push('/dashboard?welcome=1');
      }
      router.refresh();
    } catch {
      const msg = 'Tidak dapat terhubung ke server. Coba lagi.';
      setStatusMsg('');
      setErrorMsg(msg);
      showToast('error', msg, toastId);
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAFAF8] px-4 py-8">
      <div className="w-full max-w-md rounded-[10px] border border-[#E5E7EB] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[10px] bg-[#1E3A5F] text-base font-bold text-white">
            TS
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1F2933]">
            Masuk ke TimSync
          </h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            Manajemen tugas tim yang ringkas dan terstruktur
          </p>
        </div>

        {/* Pilihan Mode Login */}
        <div className="mb-6 grid grid-cols-2 gap-2 rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('team');
              setErrorMsg('');
            }}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] px-3 text-sm font-medium transition ${
              mode === 'team'
                ? 'bg-[#1E3A5F] text-white'
                : 'text-[#4B5563] hover:text-[#1F2933]'
            }`}
          >
            <Users className="h-4 w-4 shrink-0" />
            <span>Ketua / Anggota</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('management');
              setErrorMsg('');
            }}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] px-3 text-sm font-medium transition ${
              mode === 'management'
                ? 'bg-[#1E3A5F] text-white'
                : 'text-[#4B5563] hover:text-[#1F2933]'
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Admin / Manpro</span>
          </button>
        </div>

        {statusMsg && (
          <div
            role="status"
            className={`mb-5 flex items-center gap-2.5 rounded-[10px] border px-4 py-3 text-sm ${
              redirecting
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-blue-200 bg-blue-50 text-blue-800'
            }`}
          >
            {redirecting ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
            )}
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mb-5 rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'team' && (
            <div>
              <label
                htmlFor="teamCode"
                className="mb-1.5 block text-sm font-medium text-[#1F2933]"
              >
                Kode Tim
              </label>
              <input
                id="teamCode"
                type="text"
                required
                value={teamCode}
                onChange={(e) => setTeamCode(e.target.value.toUpperCase())}
                placeholder="Contoh: A7K9M2"
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 py-2.5 font-mono text-sm uppercase tracking-wider text-[#1F2933] outline-none transition focus:border-[#1E3A5F]"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="username"
              className="mb-1.5 block text-sm font-medium text-[#1F2933]"
            >
              Username
            </label>
            <input
              id="username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Masukkan username Anda"
              className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-sm text-[#1F2933] outline-none transition focus:border-[#1E3A5F]"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-sm font-medium text-[#1F2933]"
            >
              Password
            </label>
            <div className="relative flex items-center">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] bg-white py-2.5 pl-3.5 pr-12 text-sm text-[#1F2933] outline-none transition focus:border-[#1E3A5F]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={
                  showPassword ? 'Sembunyikan password' : 'Lihat password'
                }
                className="absolute right-1 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] text-[#6B7280] hover:text-[#1F2933]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || redirecting}
            className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-60"
          >
            {loading || redirecting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Lock className="h-4 w-4" />
            )}
            <span>
              {redirecting
                ? 'Mengalihkan...'
                : loading
                  ? 'Memproses Login...'
                  : 'Masuk'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#FAFAF8] text-sm text-[#6B7280]">
          Memuat halaman login...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
