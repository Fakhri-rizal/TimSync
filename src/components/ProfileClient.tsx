'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save, KeyRound } from 'lucide-react';
import { ROLE_LABELS, type Profile } from '@/types/database';
import { useToast } from '@/components/ToastProvider';
import { PwaInstallGuide } from '@/components/PwaInstallGuide';

interface ProfileClientProps {
  initialProfile: Profile;
}

export function ProfileClient({ initialProfile }: ProfileClientProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [username, setUsername] = useState(initialProfile.username);
  const [fullName, setFullName] = useState(initialProfile.full_name);
  const [notificationEmail, setNotificationEmail] = useState(
    initialProfile.notification_email ?? ''
  );
  const [whatsappNumber, setWhatsappNumber] = useState(
    initialProfile.whatsapp_number ?? ''
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (savingProfile) return;
    setProfileMsg(null);
    setSavingProfile(true);
    const toastId = showToast('loading', 'Menyimpan perubahan profil...');
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          full_name: fullName.trim(),
          notification_email: notificationEmail.trim(),
          whatsapp_number: whatsappNumber.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal memperbarui profil.';
        setProfileMsg({ type: 'error', text: msg });
        showToast('error', msg, toastId);
        return;
      }
      if (data.profile?.whatsapp_number !== undefined) {
        setWhatsappNumber(data.profile.whatsapp_number ?? '');
      }
      setProfileMsg({
        type: 'success',
        text: 'Profil berhasil diperbarui.',
      });
      showToast('success', 'Profil berhasil diperbarui.', toastId);
      router.refresh();
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setProfileMsg({ type: 'error', text: msg });
      showToast('error', msg, toastId);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (savingPwd) return;
    setPwdMsg(null);

    if (newPassword.length < 8) {
      const msg = 'Password baru minimal 8 karakter.';
      setPwdMsg({ type: 'error', text: msg });
      showToast('error', msg);
      return;
    }
    if (newPassword !== confirmPassword) {
      const msg = 'Konfirmasi password tidak cocok.';
      setPwdMsg({ type: 'error', text: msg });
      showToast('error', msg);
      return;
    }

    setSavingPwd(true);
    const toastId = showToast('loading', 'Memperbarui password...');
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Gagal mengganti password.';
        setPwdMsg({ type: 'error', text: msg });
        showToast('error', msg, toastId);
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwdMsg({
        type: 'success',
        text: 'Password berhasil diperbarui.',
      });
      showToast('success', 'Password berhasil diperbarui.', toastId);
    } catch {
      const msg = 'Gagal terhubung ke server.';
      setPwdMsg({ type: 'error', text: msg });
      showToast('error', msg, toastId);
    } finally {
      setSavingPwd(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1F2933]">Profil Akun</h1>
        <p className="mt-1 text-sm text-[#6B7280]">
          Peran: <span className="font-medium text-[#1F2933]">{ROLE_LABELS[initialProfile.role]}</span>
          {initialProfile.team
            ? ` • Tim: ${initialProfile.team.name} (${initialProfile.team.code})`
            : ''}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSaveProfile}
          className="rounded-[10px] border border-[#E5E7EB] bg-white p-6"
        >
          <h2 className="text-base font-semibold text-[#1F2933]">
            Informasi Akun
          </h2>

          {profileMsg && (
            <div
              role="alert"
              className={`mt-4 rounded-[10px] border px-4 py-3 text-sm ${
                profileMsg.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {profileMsg.text}
            </div>
          )}

          <div className="mt-4 space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#1F2933]">
                Username
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#1F2933]">
                Nama Lengkap
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#1F2933]">
                Nomor WhatsApp Notifikasi (Opsional)
              </label>
              <input
                type="tel"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="Contoh: 6281234567890"
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
              <p className="mt-1 text-xs text-[#6B7280]">
                Format 628... Hanya digunakan untuk notifikasi akun Anda sendiri.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#1F2933]">
                Email Notifikasi (Opsional)
              </label>
              <input
                type="email"
                value={notificationEmail}
                onChange={(e) => setNotificationEmail(e.target.value)}
                placeholder="nama@email.com"
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{savingProfile ? 'Menyimpan...' : 'Simpan Profil'}</span>
            </button>
          </div>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="rounded-[10px] border border-[#E5E7EB] bg-white p-6"
        >
          <h2 className="text-base font-semibold text-[#1F2933]">
            Ubah Password
          </h2>

          {pwdMsg && (
            <div
              role="alert"
              className={`mt-4 rounded-[10px] border px-4 py-3 text-sm ${
                pwdMsg.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {pwdMsg.text}
            </div>
          )}

          <div className="mt-4 space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#1F2933]">
                Password Saat Ini
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#1F2933]">
                Password Baru
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#1F2933]">
                Konfirmasi Password Baru
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="min-h-[44px] w-full rounded-[10px] border border-[#E5E7EB] px-3.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>

            <button
              type="submit"
              disabled={savingPwd}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] bg-[#1E3A5F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#162C49] disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              <span>{savingPwd ? 'Memperbarui...' : 'Perbarui Password'}</span>
            </button>
          </div>
        </form>
      </div>

      <PwaInstallGuide />
    </div>
  );
}
