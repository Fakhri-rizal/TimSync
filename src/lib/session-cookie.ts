export const LAST_ACTIVE_COOKIE = 'timsync_last_active';
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 menit

function getHmacSecret(): string {
  return (
    process.env.SESSION_HMAC_SECRET?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    ''
  );
}

async function computeHmacHex(data: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(data)
  );
  return Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signLastActiveCookie(ts: number): Promise<string> {
  const secret = getHmacSecret();
  const payload = String(ts);
  if (!secret) {
    throw new Error('SESSION_HMAC_SECRET atau SUPABASE_SECRET_KEY wajib diisi.');
  }
  const sig = await computeHmacHex(payload, secret);
  return `${payload}.${sig}`;
}

export async function verifyLastActiveCookie(
  raw: string | undefined,
  maxIdleMs = IDLE_TIMEOUT_MS
): Promise<{ valid: boolean; reason?: 'missing' | 'invalid' | 'expired'; ts?: number }> {
  if (!raw) {
    return { valid: false, reason: 'missing' };
  }
  const parts = raw.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'invalid' };
  }
  const [tsStr, sigHex] = parts;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || ts <= 0 || !/^[a-f0-9]{64}$/.test(sigHex)) {
    return { valid: false, reason: 'invalid' };
  }

  const secret = getHmacSecret();
  if (!secret) {
    return { valid: false, reason: 'invalid' };
  }
  const expectedSig = await computeHmacHex(tsStr, secret);
  if (!constantTimeEqual(sigHex, expectedSig)) {
    return { valid: false, reason: 'invalid' };
  }

  if (Date.now() - ts > maxIdleMs) {
    return { valid: false, reason: 'expired', ts };
  }

  return { valid: true, ts };
}
