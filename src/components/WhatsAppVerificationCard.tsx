'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  MessageCircle,
  Power,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useToast } from '@/components/ToastProvider';
import { ConfirmDialog } from '@/components/ConfirmDialog';

interface WhatsAppVerificationCardProps {
  username: string;
  initialNumber: string | null;
  initialVerified: boolean;
}

export function WhatsAppVerificationCard({
  username,
  initialNumber,
  initialVerified,
}: WhatsAppVerificationCardProps) {
  const { showToast } = useToast();
  const [verifiedNumber, setVerifiedNumber] = useState<string | null>(
    initialVerified ? initialNumber : null
  );
  const [inputNumber, setInputNumber] = useState(initialNumber ?? '');
  const [pendingNumber, setPendingNumber] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [confirmDisableOpen, setConfirmDisableOpen] = useState(false);

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    if (requestingOtp || !inputNumber.trim()) return;
    setRequestingOtp(true);
    const toastId = showToast('loading', 'Mengirim kode OTP ke WhatsApp...');
    try {
      const res = await fetch('/api/profile/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request_otp',
          whatsapp_number: inputNumber.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Gagal mengirim OTP.', toastId);
        return;
      }
      setPendingNumber(data.pendingNumber);
      setOtpCode('');
      showToast(
        'success',
        data.simulated
          ? 'OTP simulasi dibuat (cek log server). Berlaku 5 menit.'
          : `Kode OTP dikirim ke ${data.pendingNumber}. Berlaku 5 menit.`,
        toastId
      );
    } catch {
      showToast('error', 'Gagal terhubung ke server.', toastId);
    } finally {
      setRequestingOtp(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (verifyingOtp || !otpCode.trim()) return;
    setVerifyingOtp(true);
    const toastId = showToast('loading', 'Memverifikasi kode OTP...');
    try {
      const res = await fetch('/api/profile/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_otp',
          otp: otpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Verifikasi OTP gagal.', toastId);
        return;
      }
      setVerifiedNumber(data.whatsapp_number);
      setInputNumber(data.whatsapp_number ?? '');
      setPendingNumber(null);
      setOtpCode('');
      showToast(
        'success',
        'Nomor WhatsApp berhasil diverifikasi dan diaktifkan.',
        toastId
      );
    } catch {
      showToast('error', 'Gagal terhubung ke server.', toastId);
    } finally {
      setVerifyingOtp(false);
    }
  }

  async function handleDisableWa() {
    if (disabling) return;
    setDisabling(true);
    const toastId = showToast('loading', 'Menonaktifkan notifikasi WhatsApp...');
    try {
      const res = await fetch('/api/profile/whatsapp', { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(
          'error',
          data.error || 'Gagal menonaktifkan notifikasi WhatsApp.',
          toastId
        );
        return;
      }
      setVerifiedNumber(null);
      setPendingNumber(null);
      setInputNumber('');
      setOtpCode('');
      setConfirmDisableOpen(false);
      showToast('success', 'Notifikasi WhatsApp dinonaktifkan.', toastId);
    } catch {
      showToast('error', 'Gagal terhubung ke server.', toastId);
    } finally {
      setDisabling(false);
    }
  }

  return (
    <div className="rounded-[10px] border border-[#E5E7EB] bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-emerald-600" />
          <h2 className="text-base font-semibold text-[#1F2933]">
            Notifikasi WhatsApp Akun (@{username})
          </h2>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
            verifiedNumber
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-gray-100 text-[#4B5563]'
          }`}
        >
          {verifiedNumber ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Terverifikasi ({verifiedNumber})</span>
            </>
          ) : (
            <span>Belum Terhubung</span>
          )}
        </span>
      </div>

      <p className="text-xs leading-relaxed text-[#6B7280]">
        Nomor WhatsApp harus diverifikasi dengan kode OTP (berlaku 5 menit,
        maksimal 5 kali percobaan). Satu nomor hanya terhubung ke akun Anda
        sendiri.
      </p>

      <form onSubmit={handleRequestOtp} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="tel"
          required
          value={inputNumber}
          onChange={(e) => setInputNumber(e.target.value)}
          placeholder="Contoh: 6281234567890"
          className="min-h-[44px] flex-1 rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
        />
        <button
          type="submit"
          disabled={requestingOtp || !inputNumber.trim()}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          <span>{requestingOtp ? 'Mengirim...' : 'Kirim Kode OTP'}</span>
        </button>
      </form>

      {pendingNumber && (
        <form
          onSubmit={handleVerifyOtp}
          className="rounded-[10px] border border-blue-200 bg-blue-50/60 p-4 space-y-3"
        >
          <p className="text-xs font-medium text-blue-950">
            Masukkan 6 digit kode OTP yang dikirim ke{' '}
            <span className="font-mono font-bold">{pendingNumber}</span>:
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={otpCode}
              onChange={(e) =>
                setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
              }
              placeholder="6 digit OTP"
              className="min-h-[44px] flex-1 rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 font-mono text-sm tracking-widest outline-none focus:border-[#1E3A5F]"
            />
            <button
              type="submit"
              disabled={verifyingOtp || otpCode.length !== 6}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{verifyingOtp ? 'Memeriksa...' : 'Verifikasi OTP'}</span>
            </button>
          </div>
        </form>
      )}

      {verifiedNumber && (
        <div className="flex justify-end border-t border-[#E5E7EB] pt-3">
          <button
            type="button"
            disabled={disabling}
            onClick={() => setConfirmDisableOpen(true)}
            className="flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-red-200 px-4 text-sm font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
          >
            <Power className="h-4 w-4" />
            <span>Nonaktifkan Notifikasi WA</span>
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmDisableOpen}
        title="Nonaktifkan Notifikasi WhatsApp?"
        description={`Nomor WhatsApp ${verifiedNumber} akan dilepas dari akun Anda dan tidak akan menerima notifikasi tugas lagi.`}
        confirmLabel="Ya, Nonaktifkan"
        destructive
        loading={disabling}
        onConfirm={handleDisableWa}
        onCancel={() => setConfirmDisableOpen(false)}
      />
    </div>
  );
}
