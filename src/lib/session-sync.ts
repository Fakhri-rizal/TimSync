'use client';

const CHANNEL_NAME = 'timsync-auth-sync';
const STORAGE_KEY = 'timsync_auth_event';

export type AuthSyncMessage =
  | { type: 'LOGOUT'; ts: number }
  | { type: 'USER_CHANGED'; userId: string; ts: number };

export function broadcastAuthEvent(msg: AuthSyncMessage) {
  if (typeof window === 'undefined') return;
  try {
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(msg);
      ch.close();
    }
  } catch {
    // Abaikan jika BroadcastChannel tidak didukung
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(msg));
  } catch {
    // Abaikan jika storage penuh/dibatasi
  }
}

export function subscribeAuthEvents(
  onMessage: (msg: AuthSyncMessage) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let ch: BroadcastChannel | null = null;
  if ('BroadcastChannel' in window) {
    try {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (event) => {
        if (event?.data?.type) {
          onMessage(event.data as AuthSyncMessage);
        }
      };
    } catch {
      ch = null;
    }
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as AuthSyncMessage;
      if (parsed?.type) onMessage(parsed);
    } catch {
      // Abaikan JSON tidak valid
    }
  };

  window.addEventListener('storage', onStorage);
  return () => {
    if (ch) ch.close();
    window.removeEventListener('storage', onStorage);
  };
}
