'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  ClipboardList,
  Users,
  FolderKanban,
  Bell,
  History,
  UserCircle,
  LogOut,
  Loader2,
} from 'lucide-react';
import { ROLE_LABELS, type Profile } from '@/types/database';
import { useToast } from '@/components/ToastProvider';
import { SessionGuard } from '@/components/SessionGuard';
import { createClient as createBrowserSupabase } from '@/lib/supabase/client';
import { broadcastAuthEvent } from '@/lib/session-sync';

interface AppShellProps {
  profile: Profile;
  children: React.ReactNode;
}

export function AppShell({ profile, children }: AppShellProps) {
  const pathname = usePathname();
  const { showToast } = useToast();
  const [loggingOut, setLoggingOut] = useState(false);
  const [navigatingTo, setNavigatingTo] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    setNavigatingTo(null);
  }, [pathname]);

  useEffect(() => {
    let active = true;
    const fetchUnread = async () => {
      try {
        const res = await fetch('/api/notifications');
        if (!res.ok) return;
        const data = await res.json();
        if (active && typeof data.unreadCount === 'number') {
          setUnreadCount(data.unreadCount);
        }
      } catch {
        // Abaikan error sesaat
      }
    };
    void fetchUnread();

    const supabase = createBrowserSupabase();
    const channel = supabase
      .channel(`unread-badge-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${profile.id}`,
        },
        () => {
          void fetchUnread();
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [profile.id]);

  const navItems = [
    {
      href: '/dashboard',
      label: 'Beranda',
      icon: LayoutDashboard,
      visible: true,
    },
    {
      href: '/tugas',
      label: 'Tugas',
      icon: ClipboardList,
      visible: profile.role !== 'admin',
    },
    {
      href: '/tim',
      label: 'Kelola Tim',
      icon: FolderKanban,
      visible: profile.role === 'manpro',
    },
    {
      href: '/anggota',
      label:
        profile.role === 'admin'
          ? 'Kelola Manpro'
          : profile.role === 'manpro'
            ? 'Kelola Ketua'
            : 'Kelola Anggota',
      icon: Users,
      visible: profile.role !== 'anggota',
    },
    {
      href: '/riwayat',
      label: 'Riwayat',
      icon: History,
      visible: profile.role === 'admin',
    },
    {
      href: '/notifikasi',
      label: 'Notifikasi',
      icon: Bell,
      visible: true,
      badge: unreadCount,
    },
    {
      href: '/profil',
      label: 'Profil',
      icon: UserCircle,
      visible: true,
    },
  ].filter((item) => item.visible);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    const toastId = showToast('loading', 'Mengakhiri sesi...');
    try {
      const supabase = createBrowserSupabase();
      await supabase.removeAllChannels();
      await fetch('/api/auth/logout', { method: 'POST' });
      broadcastAuthEvent({ type: 'LOGOUT', ts: Date.now() });
      showToast('success', 'Anda telah keluar dari TimSync.', toastId);
      window.location.replace('/login');
    } catch {
      showToast('error', 'Gagal keluar dari sesi.', toastId);
      setLoggingOut(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#1F2933] md:flex">
      <SessionGuard currentUserId={profile.id} />
      {/* Sidebar Desktop */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-[#E5E7EB] md:bg-white">
        <div className="border-b border-[#E5E7EB] px-6 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#1E3A5F] text-sm font-bold text-white">
              TS
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-[#1E3A5F]">
                TimSync
              </p>
              <p className="text-xs text-[#6B7280]">
                {ROLE_LABELS[profile.role]}
              </p>
            </div>
          </div>
          {profile.team && (
            <div className="mt-3 rounded-[10px] border border-[#E5E7EB] bg-[#FAFAF8] px-3 py-2 text-xs">
              <p className="truncate font-medium text-[#1F2933]">
                {profile.team.name}
              </p>
              <p className="mt-0.5 font-mono text-[#6B7280]">
                Kode: {profile.team.code}
              </p>
            </div>
          )}
        </div>

        <nav className="flex-1 space-y-2 p-4" aria-label="Navigasi Utama">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));
            const isLoadingNav = navigatingTo === item.href && !active;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => {
                  if (!active) setNavigatingTo(item.href);
                }}
                className={`flex min-h-[44px] items-center gap-3 rounded-[10px] px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-[#1F2933] hover:bg-[#FAFAF8]'
                }`}
              >
                {isLoadingNav ? (
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
                ) : (
                  <Icon className="h-5 w-5 shrink-0" />
                )}
                <span className="flex-1">{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      active
                        ? 'bg-white text-[#1E3A5F]'
                        : 'bg-[#1E3A5F] text-white'
                    }`}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[#E5E7EB] p-4">
          <div className="mb-3 px-1">
            <p className="truncate text-sm font-semibold text-[#1F2933]">
              {profile.full_name}
            </p>
            <p className="truncate text-xs text-[#6B7280]">
              @{profile.username}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            <span>{loggingOut ? 'Keluar...' : 'Keluar'}</span>
          </button>
        </div>
      </aside>

      {/* Konten Utama + Header Mobile */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-[#E5E7EB] bg-white px-4 py-3 md:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#1E3A5F] text-sm font-bold text-white">
              TS
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#1E3A5F]">
                TimSync
              </p>
              <p className="truncate text-xs text-[#6B7280]">
                {ROLE_LABELS[profile.role]}
                {profile.team ? ` • ${profile.team.code}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/notifikasi"
              aria-label="Notifikasi"
              className="relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] border border-[#E5E7EB] text-[#1E3A5F] hover:bg-gray-50"
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute right-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              aria-label="Keluar"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] border border-[#E5E7EB] text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 md:px-8 md:py-8 md:pb-10">
          {children}
        </main>

        {/* Navigasi Bawah Mobile */}
        <nav
          aria-label="Navigasi Mobile"
          className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-[#E5E7EB] bg-white md:hidden"
        >
          <div className="flex items-center justify-around px-2 py-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));
              const isLoadingNav = navigatingTo === item.href && !active;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => {
                    if (!active) setNavigatingTo(item.href);
                  }}
                  className={`flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[10px] px-1 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'text-[#1E3A5F]'
                      : 'text-[#6B7280] hover:text-[#1F2933]'
                  }`}
                >
                  {isLoadingNav ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[#1E3A5F]" />
                  ) : (
                    <Icon
                      className={`h-5 w-5 ${active ? 'stroke-[2.4]' : ''}`}
                    />
                  )}
                  <span className="truncate max-w-[72px]">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
