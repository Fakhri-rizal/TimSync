'use client';

import { useEffect, useRef } from 'react';
import { createClient as createBrowserSupabase } from '@/lib/supabase/client';
import {
  broadcastAuthEvent,
  subscribeAuthEvents,
} from '@/lib/session-sync';

const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 menit

export function SessionGuard({ currentUserId }: { currentUserId: string }) {
  const lastActivityRef = useRef<number>(Date.now());
  const signingOutRef = useRef(false);

  useEffect(() => {
    const supabase = createBrowserSupabase();

    // 1. Cegah bfcache menampilkan data lama saat tombol Back ditekan
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        window.location.reload();
      }
    };
    window.addEventListener('pageshow', handlePageShow);

    // 2. Sinkronisasi antar tab (Logout atau Ganti Akun di tab lain)
    const unsubscribeBroadcast = subscribeAuthEvents((msg) => {
      if (msg.type === 'LOGOUT') {
        void supabase.removeAllChannels();
        window.location.replace('/login');
      } else if (msg.type === 'USER_CHANGED' && msg.userId !== currentUserId) {
        void supabase.removeAllChannels();
        window.location.reload();
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        void supabase.removeAllChannels();
        window.location.replace('/login');
      }
    });

    // 3. Pelacakan aktivitas & auto-logout setelah 30 menit tidak aktif
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    const activityEvents = [
      'mousemove',
      'keydown',
      'click',
      'scroll',
      'touchstart',
    ];
    for (const ev of activityEvents) {
      window.addEventListener(ev, markActive, { passive: true });
    }

    const idleInterval = window.setInterval(async () => {
      if (signingOutRef.current) return;
      if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        signingOutRef.current = true;
        try {
          await supabase.removeAllChannels();
          await fetch('/api/auth/logout', { method: 'POST' });
        } finally {
          broadcastAuthEvent({ type: 'LOGOUT', ts: Date.now() });
          window.location.replace('/login?error=sesi_habis');
        }
      }
    }, 30_000);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      unsubscribeBroadcast();
      authListener.subscription.unsubscribe();
      for (const ev of activityEvents) {
        window.removeEventListener(ev, markActive);
      }
      window.clearInterval(idleInterval);
    };
  }, [currentUserId]);

  return null;
}
