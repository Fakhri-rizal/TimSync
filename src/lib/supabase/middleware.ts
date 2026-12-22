import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  IDLE_TIMEOUT_MS,
  LAST_ACTIVE_COOKIE,
  signLastActiveCookie,
  verifyLastActiveCookie,
} from '@/lib/session-cookie';

const PUBLIC_PATHS = ['/login'];
const PUBLIC_API_PREFIXES = ['/api/auth/login', '/api/auth/logout', '/api/cron/'];
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function generateNonce(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function buildCspHeader(nonce: string): string {
  const isProd = process.env.NODE_ENV === 'production';
  const scriptSrc = isProd
    ? `'self' 'nonce-${nonce}' 'strict-dynamic'`
    : `'self' 'unsafe-inline' 'unsafe-eval'`;

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.supabase.co",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

function applySecurityAndNoStore(
  response: NextResponse,
  csp: string,
  noStore: boolean
) {
  response.headers.set('Content-Security-Policy', csp);
  if (noStore) {
    response.headers.set(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, private'
    );
    response.headers.set('Pragma', 'no-cache');
    response.headers.set('Expires', '0');
  }
  return response;
}

function isValidMutationOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  const expectedHost = host?.toLowerCase();

  const hasSessionCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith('sb-') || c.name === LAST_ACTIVE_COOKIE);

  if (!origin) {
    // Request mutasi yang membawa cookie sesi wajib menyertakan header Origin
    return !hasSessionCookie;
  }

  try {
    return new URL(origin).host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const nonce = generateNonce();
  const cspHeader = buildCspHeader(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);

  // Perlindungan CSRF untuk seluruh API mutasi (kecuali cron yang memakai Bearer secret)
  if (
    pathname.startsWith('/api/') &&
    !pathname.startsWith('/api/cron/') &&
    MUTATING_METHODS.has(request.method.toUpperCase())
  ) {
    if (!isValidMutationOrigin(request)) {
      return applySecurityAndNoStore(
        NextResponse.json(
          { error: 'Permintaan lintas origin atau tanpa Origin ditolak (CSRF protection).' },
          { status: 403 }
        ),
        cspHeader,
        true
      );
    }
  }

  let supabaseResponse = NextResponse.next({
    request: { headers: requestHeaders },
  });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    return applySecurityAndNoStore(supabaseResponse, cspHeader, false);
  }

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({
          request: { headers: requestHeaders },
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  if (
    PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/icons') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/sw.js' ||
    pathname === '/favicon.ico'
  ) {
    return applySecurityAndNoStore(supabaseResponse, cspHeader, false);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isPublicPage = PUBLIC_PATHS.includes(pathname);

  if (!user) {
    if (isPublicPage) {
      return applySecurityAndNoStore(supabaseResponse, cspHeader, false);
    }
    if (pathname.startsWith('/api/')) {
      return applySecurityAndNoStore(
        NextResponse.json(
          { error: 'Sesi tidak valid. Silakan login kembali.' },
          { status: 401 }
        ),
        cspHeader,
        true
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    return applySecurityAndNoStore(NextResponse.redirect(loginUrl), cspHeader, true);
  }

  // Verifikasi cookie timsync_last_active (HMAC + batas waktu 30 menit).
  // Jika hilang, tidak valid, atau kadaluarsa, akhiri sesi segera.
  const lastActiveRaw = request.cookies.get(LAST_ACTIVE_COOKIE)?.value;
  const verification = await verifyLastActiveCookie(lastActiveRaw, IDLE_TIMEOUT_MS);

  if (!verification.valid) {
    await supabase.auth.signOut();
    if (pathname.startsWith('/api/')) {
      const res = NextResponse.json(
        {
          error:
            verification.reason === 'expired'
              ? 'Sesi berakhir otomatis karena tidak aktif selama 30 menit.'
              : 'Sesi tidak valid. Silakan login kembali.',
        },
        { status: 401 }
      );
      res.cookies.delete(LAST_ACTIVE_COOKIE);
      return applySecurityAndNoStore(res, cspHeader, true);
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('error', 'sesi_habis');
    const res = NextResponse.redirect(loginUrl);
    res.cookies.delete(LAST_ACTIVE_COOKIE);
    return applySecurityAndNoStore(res, cspHeader, true);
  }

  // Perbarui cookie aktivitas terakhir jika sudah lewat 60 detik
  const now = Date.now();
  if (verification.ts && now - verification.ts > 60_000) {
    const signedCookie = await signLastActiveCookie(now);
    supabaseResponse.cookies.set(LAST_ACTIVE_COOKIE, signedCookie, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24,
    });
  }

  if (pathname.startsWith('/api/')) {
    return applySecurityAndNoStore(supabaseResponse, cspHeader, true);
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select(
      'id, is_active, must_change_password, team_id, team:teams!profiles_team_id_fkey(is_active)'
    )
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) {
    return applySecurityAndNoStore(supabaseResponse, cspHeader, true);
  }

  const teamData = Array.isArray(profile?.team)
    ? profile?.team[0]
    : profile?.team;

  const isAccountValid =
    Boolean(profile) &&
    profile?.is_active === true &&
    (!profile?.team_id || teamData?.is_active !== false);

  if (!isAccountValid) {
    await supabase.auth.signOut();
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('error', 'akun_nonaktif');
    const res = NextResponse.redirect(loginUrl);
    res.cookies.delete(LAST_ACTIVE_COOKIE);
    return applySecurityAndNoStore(res, cspHeader, true);
  }

  if (profile?.must_change_password) {
    const allowedWhenMustChange =
      pathname === '/ganti-password' ||
      pathname === '/api/auth/change-password' ||
      pathname === '/api/auth/logout';

    if (!allowedWhenMustChange) {
      const changeUrl = request.nextUrl.clone();
      changeUrl.pathname = '/ganti-password';
      return applySecurityAndNoStore(NextResponse.redirect(changeUrl), cspHeader, true);
    }
    return applySecurityAndNoStore(supabaseResponse, cspHeader, true);
  }

  if (pathname === '/login' || pathname === '/ganti-password' || pathname === '/') {
    const dashUrl = request.nextUrl.clone();
    dashUrl.pathname = '/dashboard';
    return applySecurityAndNoStore(NextResponse.redirect(dashUrl), cspHeader, true);
  }

  return applySecurityAndNoStore(supabaseResponse, cspHeader, true);
}
